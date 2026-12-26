const axios = require("axios");
const path = require("path");
const Case = require(path.join(global.__basedir, 'db/schemas/eic/case.js'));
const RegistryCase = require(path.join(global.__basedir, 'utils/registry.js'));
const { getBlacklist } = require(path.join(global.__basedir, 'utils/clanLabs.js'));
const { getGroupBlacklistsForUser } = require(path.join(global.__basedir, 'utils/clanLabs.js'))
const { checkTnic } = require(path.join(global.__basedir, 'utils/tnic.js'));
const { checkRegistry } = require(path.join(global.__basedir, 'utils/xtracker.js'));
const PendingRequest = require(path.join(global.__basedir, 'db/schemas/pendingRequest.js'));

// Checks listed here only raise a warning (request is left pending for manual review).
// Every other check declines the request. Move names in/out to change the behaviour.
const WARNING_CHECKS = new Set(['Registries', 'Xtracker','External DBs']);

const CHECK_LABELS = {
    'AccountAge': 'Account Age',
    'EIC': 'EIC Case',
    'Registries': 'External Registries case',
    'User Blacklist': 'ClanLabs User Blacklist',
    'Group Blacklist': 'ClanLabs Group Blacklist',
    'TNI check': 'TNI Membership',
    'Xtracker check': 'Xtracker case',
    'External DBs': 'External Info from External DBs by TNIC API',
};

function truncate(str, max) {
    str = String(str ?? '');
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}
function flattenChecks(info) {
    return (info?.checks || [])
        .map((c) => {
            const [name, detail] = Object.entries(c || {})[0] || [];
            return { name, label: CHECK_LABELS[name] || name, failed: detail?.result === true && detail?.severity !== 'warn', warned: detail?.result === true && detail?.severity === 'warn', reason: detail?.reason || '' };
        })
        .filter((c) => c.name);
}

function formatAge(info) {
    if (typeof info?.age !== 'number' || Number.isNaN(info.age)) return 'Unknown';
    const days = Math.floor(info.age);
    const created = info.createdAt ? ` (created <t:${info.createdAt}:D>)` : '';
    return `${days} day${days === 1 ? '' : 's'}${created}`;
}


function buildInfoFields(info) {
    if (!info) return [];
    const fields = [{ name: 'Account Age', value: formatAge(info), inline: true }];
    const checks = flattenChecks(info);
    if (checks.length) {
        fields.push({
            name: 'Checks',
            value: checks.map((c) => `${c.failed ? '❌' : c.warned ? '⚠️' : '✅'} ${c.label}`).join('\n'),
            inline: false,
        });
    }
    return fields;
}


function buildFailedCheckFields(info) {
    return flattenChecks(info)
        .filter((c) => c.failed)
        .map((c) => ({ name: `❌ ${c.label}`, value: truncate(c.reason || 'No details provided.', 700), inline: false }));
}

// Break any "@" so text from external sources can't ping (the webhook route would deny the message)
function defuseMentions(text) {
    return String(text ?? '').replace(/@/g, '@\u200b');
}

function buildWarningFields(info) {
    return flattenChecks(info)
        .filter((c) => c.warned)
        .map((c) => ({ name: `⚠️ ${c.label}`, value: truncate(defuseMentions(c.reason || 'No details provided.'), 700), inline: false }));
}

async function sendPendingWebhook(userId, groupId, username, info) {
    let target = process.env.pendingWebhookCode;
    if (process.env.NODE_ENV !== 'production') {
        target = process.env.OFFICE_CODE;
    }
    const ping = "<@&934982832827281488>"
    const passed = flattenChecks(info).filter((c) => !c.failed && !c.warned);
    const embed = {
        content: ping,
        title: "⚠️ Join Request Pending Review",
        description: `[${username}](https://www.roblox.com/users/${userId}/profile) needs a manual decision for group [${groupId}](https://www.roblox.com/groups/${groupId}).`,
        color: 0xffcc00,
        fields: [
            { name: 'User ID', value: String(userId), inline: true },
            { name: 'Group ID', value: String(groupId), inline: true },
            { name: 'Account Age', value: formatAge(info), inline: true },
            { name: 'Passed', value: passed.map((c) => `✅ ${c.label}`).join('\n') || 'None', inline: false },
            ...buildWarningFields(info),
        ],
        footer: {
            text: `The Vanguard Development Team ` + process.env.NODE_ENV,
        },
        timestamp: new Date().toISOString(),
    };


    const payload = {
        username: 'Storcale-API',
        embeds: [embed],
    };

    const baseUrl = process.env.NODE_ENV === 'production'
        ? 'https://storcale-api.omegadev.xyz'
        : 'http://localhost:9902';
    const url = `${baseUrl}/api/tniv/webhooks?target=${encodeURIComponent(target)}`;

    const response = await axios.post(url, payload, {
        headers: {
            'Content-Type': 'application/json',
            'api-key': process.env.ADMIN_KEY || '',
        },
    });

    return response.data;
}

// send webhook via api
async function sendAcceptedWebhook(userId, groupId, username, info) {
    let target = process.env.pendingWebhookCode;
    if (process.env.NODE_ENV !== 'production') {
        target = process.env.OFFICE_CODE;
    }

    const embed = {
        title: "Join Request Accepted",
        description: `[${username}](https://www.roblox.com/users/${userId}/profile) has been accepted into group [${groupId}](https://www.roblox.com/groups/${groupId}).`,
        color: 0x00ff00,
        fields: [
            { name: 'User ID', value: String(userId), inline: true },
            { name: 'Group ID', value: String(groupId), inline: true },
            ...buildInfoFields(info),
        ],
        footer: {
            text: `The Vanguard Development Team ` + process.env.NODE_ENV,
        },
        timestamp: new Date().toISOString(),
    };

    const payload = {
        username: 'Storcale-API',
        embeds: [embed],
    };

    const baseUrl = process.env.NODE_ENV === 'production'
        ? 'https://storcale-api.omegadev.xyz'
        : 'http://localhost:9902';
    const url = `${baseUrl}/api/tniv/webhooks?target=${encodeURIComponent(target)}`;

    const response = await axios.post(url, payload, {
        headers: {
            'Content-Type': 'application/json',
            'api-key': process.env.ADMIN_KEY || '',
        },
    });

    return response.data;
}
async function sendDeclinedWebhook(userId, groupId, reasonText, username, info) {
    let target = process.env.pendingWebhookCode;
    if (process.env.NODE_ENV != 'production') {
        target = process.env.OFFICE_CODE;
    }

    const embed = {
        title: "Join Request Declined",
        description: `[${username || userId}](https://www.roblox.com/users/${userId}/profile) has been declined from group [${groupId}](https://www.roblox.com/groups/${groupId}).`,
        color: 0xff0000,
        fields: [
            { name: 'User ID', value: String(userId), inline: true },
            { name: 'Group ID', value: String(groupId), inline: true },
            { name: 'Reason', value: reasonText || "No reason specified (human requested).", inline: false },
            ...buildInfoFields(info),
            ...buildFailedCheckFields(info),
            ...buildWarningFields(info),
        ],
        footer: {
            text: `The Vanguard Development Team ` + process.env.NODE_ENV,
        },
        timestamp: new Date().toISOString(),
    };

    const payload = {
        username: 'Storcale-API',
        embeds: [embed],
    };

    const baseUrl = process.env.NODE_ENV === 'production'
        ? 'https://storcale-api.omegadev.xyz'
        : 'http://localhost:9902';
    const url = `${baseUrl}/api/tniv/webhooks?target=${encodeURIComponent(target)}`;

    const response = await axios.post(url, payload, {
        headers: {
            'Content-Type': 'application/json',
            'api-key': process.env.ADMIN_KEY || '',
        },
    });

    return response.data;
}


async function sendBanUpdateWebhook(userId, groupId, universeId, active, reason) {
    let target = process.env.NODE_ENV == 'production' ? process.env.ANTI_LOGS_CODE : process.env.OFFICE_CODE
    const embed = {
        title: "Ban updated",
        description: `[${userId}](https://www.roblox.com/users/${userId}/profile) has had his ban updated in game [${universeId}](https://www.roblox.com/games/${universeId}) to ${active}.`,
        color: active ? 0xff0000 : 0x00ff00,
        fields: [
            { name: 'User ID', value: String(userId), inline: true },
            { name: 'Universe ID', value: String(universeId), inline: true },
            { name: 'Group ID', value: String(groupId), inline: true },
            { name: 'Reason', value: String(reason), inline: true },
        ],
        footer: {
            text: `Exploit Investigation Committee Automation ` + process.env.NODE_ENV,
        },
        timestamp: new Date().toISOString(),
    };

    const payload = {
        username: 'Storcale-API',
        embeds: [embed],
    };

    const baseUrl = process.env.NODE_ENV === 'production'
        ? 'https://storcale-api.omegadev.xyz'
        : 'http://localhost:9902';
    const url = `${baseUrl}/api/tniv/webhooks?target=${encodeURIComponent(target)}`;

    const response = await axios.post(url, payload, {
        headers: {
            'Content-Type': 'application/json',
            'api-key': process.env.ADMIN_KEY || '',
        },
    });

    return response.data;
}


function sendErrorWebhook(errorMessage = "", place = "", area = "") {
    let target = process.env.NODE_ENV == 'production' ? (area == "EIC" ? process.env.ANTI_LOGS_CODE : process.env.pendingWebhookCode) : process.env.OFFICE_CODE
    const embed = {
        title: `${area} Error`,
        description: `An error occurred in ${area} - ${place} : ${errorMessage.message}`,
        color: 0xff0000,
        footer: {
            text: `The Vanguard Development Team ` + process.env.NODE_ENV,
        },
        timestamp: new Date().toISOString(),
    };

    const payload = {
        username: 'Storcale-API',
        embeds: [embed],
    };

    const baseUrl = process.env.NODE_ENV === 'production'
        ? 'https://storcale-api.omegadev.xyz'
        : 'http://localhost:9902';
    const url = `${baseUrl}/api/tniv/webhooks?target=${encodeURIComponent(target)}`;

    axios.post(url, payload, {
        headers: {
            'Content-Type': 'application/json',
            'api-key': process.env.ADMIN_KEY || '',
        },
    }).catch(err => {
        console.error('[sendErrorWebhook] Failed:', {
            code: err.code,
            message: err.message,
            response: err?.response?.data,
        });
    });
}

/**
 * Class to create a Group object.
 * @class
 * @lends groupdId
 * 
 */
class Group {
    /**
    * @param groupId {number} the group id for the game.
    */
    constructor(groupId = process.env.TNIV_GROUP_ID) {
        this.groupId = groupId;
    }
}
/**
 * Class to create a Universe/Game object.
 * @class
 * @lends universeId
 * 
 */
class Game extends Group {
    /**
    * @constructs Group
    * @param universeId {number} the universe id of the game.
    */
    constructor(universeId = '', groupId = process.env.TREASURY_ID) {
        super(groupId);
        this.universeId = universeId;
    }
    async get() {
        try {
            const response = await axios.get(
                `https://apis.roblox.com/cloud/v2/universes/${this.universeId}/places/${this.placeId}`,
                { headers: { "x-api-key": process.env.TREASURY_API_KEY } }
            );
            return response.data;
        } catch (err) {
            console.error('[getGame] Failed:', err?.response?.data || err.message);
            throw err;
        }
    }
    async getUniverse(placeid) {
        // 
        try {
            const response = await axios.get(
                `https://apis.roblox.com/universes/v1/places/${placeid}/universe`,
                { headers: { "x-api-key": process.env.TREASURY_API_KEY } }
            );
            return response.data;
        } catch (err) {
            console.error('[getUniverse] Failed:', err?.response?.data || err.message);
            throw err;
        }
    }
}
/**
 * Class to create a User object.
 * @class
 * @lends userId
 * 
 */
class User {
    constructor(userId) {
        this.userId = userId;
    }
    async getInfo() {
        const url = "https://apis.roblox.com/cloud/v2/users/" + this.userId;
        try {
            const response = await axios.get(url, { headers: { "x-api-key": process.env.ROBLOX_API_KEY } });
            return response.data;
        } catch (err) {
            console.error('[getUserInfo] Failed:', err?.response?.data || err.message);
            throw err;
        }
    }
    async getGroups() {
        const url = `https://groups.roblox.com/v1/users/${this.userId}/groups/roles?includeLocked=false&includeNotificationPreferences=false`
        try {
            const response = await axios.get(url);
            const groups = response.data.data.map(o => {
                return o.group.id;
            });
            return groups
        } catch (err) {
            console.error('[getGroups] Failed:', err?.response?.data || err.message);
            throw err;
        }
    }
}

class JoinRequest extends Group {
    /**
     * Creates an instance of JoinRequest.
     * @param {string} [userId='']
     * @param {integer} [groupId=process.env.TNIV_GROUP_ID]
     * @memberof JoinRequest
     */
    constructor(userId = '', groupId = process.env.TNIV_GROUP_ID) {
        super(groupId);
        this.userId = userId;
    }

    async getJoinRequests(maxPages = 1) {
        try {
            const params = this.userId
                ? { filter: `user=="users/${this.userId}"` }
                : { maxPageSize: 20 };
            const all = [];
            let pageToken;
            for (let page = 0; page < maxPages; page++) {
                const requests = await axios.get(
                    `https://apis.roblox.com/cloud/v2/groups/${this.groupId}/join-requests`,
                    { headers: { "x-api-key": process.env.ROBLOX_API_KEY }, params: { ...params, pageToken } }
                );
                all.push(...(requests.data.groupJoinRequests || []));
                pageToken = requests.data.nextPageToken;
                if (!pageToken) break;
            }
            return all;
        } catch (err) {
            console.error('[getJoinRequests] Failed:', err?.response?.data || err.message);
            throw err;
        }
    }

    async accept(username, info) {
        try {
            const response = await axios.post(
                `https://apis.roblox.com/cloud/v2/groups/${this.groupId}/join-requests/${this.userId}:accept`,
                {},
                { headers: { "x-api-key": process.env.ROBLOX_API_KEY } }
            );
            this.clearPending()
                .catch(e => console.error('[clearPending] Failed:', e.message));
            sendAcceptedWebhook(this.userId, this.groupId, username, info)
                .catch(e =>
                    console.error('[sendAcceptedWebhook] Failed:', e?.response?.data || e?.message)

                );

            return response.data;
        } catch (e) {
            console.error('[acceptJoinRequest] Failed:', e?.response?.data || e?.message);
            sendErrorWebhook(e?.response?.data || e?.message, "Join Request Accept", "Pending Join Requests")
            throw e;
        }
    }

    async decline(reasonText, username, info) {
        try {
            const response = await axios.post(
                `https://apis.roblox.com/cloud/v2/groups/${this.groupId}/join-requests/${this.userId}:decline`,
                {},
                { headers: { "x-api-key": process.env.ROBLOX_API_KEY } }
            );
            this.clearPending()
                .catch(e => console.error('[clearPending] Failed:', e.message));
            sendDeclinedWebhook(this.userId, this.groupId, reasonText, username, info)
                .catch(e =>
                    console.error('[sendDeclinedWebhook] Failed:', e?.response?.data || e?.message)
                );
            return response.data;
        } catch (e) {
            console.error('[declineJoinRequest] Failed:', e?.response?.data || e?.message);
            sendErrorWebhook(e?.response?.data || e?.message, "Join Request Decline", "Pending Join Requests")
            throw e;
        }
    }
    async clearPending() {
        await PendingRequest.deleteOne({ userId: String(this.userId), groupId: String(this.groupId) });
    }


    async holdForReview(username, info) {
        const key = { userId: String(this.userId), groupId: String(this.groupId) };
        const signature = flattenChecks(info).filter((c) => c.warned).map((c) => c.name).sort().join('|');
        const existing = await PendingRequest.findOne(key).lean();
        if (existing?.signature === signature) return false;

        await sendPendingWebhook(this.userId, this.groupId, username, info);

        await PendingRequest.updateOne(key, { signature }, { upsert: true });
        return true;
    }

    async processPending(n) {
        // pending requests stay in the queue, so read past the first page
        const pending = await this.getJoinRequests(3);
        let text = "";
        const data = [];
        if (!pending || pending.length === 0) {
            return { text: "No pending join requests found.", data };
        }
        const limit = Number.isInteger(n) && n > 0 ? n : pending.length;
        for (const request of pending.slice(0, limit)) {
            const userId = request.user.split("/").slice(1).join("/");
            this.userId = userId;
            try {
                const result = await processUser(userId);
                data.push(result);
                if (result.status === 'accepted') {
                    await this.accept(result.username, result);
                    text += result.username + ": Accepted\n";
                } else if (result.status === 'pending') {
                    const notified = await this.holdForReview(result.username, result);
                    text += result.username + `: Pending review${notified ? '' : ' (already reported)'}\n`;
                } else {
                    await this.decline(result.reason, result.username, result);
                    text += result.username + ": Declined\n";
                }
            } catch (err) {
                console.error(`[processPending] Error processing user ${userId}:`, err?.response?.data || err.message);
                sendErrorWebhook(err, "Process Pending", "Pending Join Requests");
                text += `${userId}: Error (${err.message})\n`;
            }
        }
        return { text, data };
    }

}

async function processUser(id) {
    try {
        const data = [];
        let failed = 0;
        let warnings = 0;
        const addCheck = (name, triggered, reason, extra = {}) => {
            const severity = WARNING_CHECKS.has(name) ? 'warn' : 'fail';
            if (triggered) severity === 'warn' ? warnings++ : failed++;
            data.push({ [name]: { result: triggered, severity, reason: triggered ? reason() : '', username, ...extra } });
        };
        const user = new User(id);
        const userInfo = await user.getInfo();
        const groups = await user.getGroups()
        const username = userInfo.name;
        const accountAge = new Date(userInfo.createTime).getTime();

        const ageInDays = (Date.now() - accountAge) / (1000 * 60 * 60 * 24);
        // Age
        addCheck('AccountAge', ageInDays < 100, () => `Account is too new (${Math.floor(ageInDays)} days old, minimum is 100)`, { age: ageInDays });

        // EIC
        const caseData = await Case.findOne({ robloxId: id, active: true });
        addCheck('EIC', !!caseData, () => `User has an active case in ${caseData.weaponMechanic}`);

        // Registries
        const registry = new RegistryCase(null, `${id}`, true);
        const found = await registry.getCases();
        const cases = Array.isArray(found) ? found : (found ? [found] : []);
        addCheck('Registries', cases.length > 0, () => cases.map(c => `**${c.source}**: ${c.usernames}\nCategory: ${c.category} | Type: ${c.type} | Strike: ${c.strike}\nNotes: ${c.notes}\nEnd date: ${c.end_date}`).join('\n\n'));

        // ClanLabs user blacklist
        const blacklist = await getBlacklist("User", id);
        addCheck('User Blacklist', !!blacklist, () => `User is blacklisted on ClanLabs: ${blacklist.name} (${blacklist.description})`);

        const groupBlacklists = await getGroupBlacklistsForUser(id, groups);
        const inBlacklistedGroup = Array.isArray(groupBlacklists) && groupBlacklists.length > 0;
        addCheck('Group Blacklist', inBlacklistedGroup, () => `User is blacklisted in ClanLabs for being in ${groupBlacklists.length} group(s): ${groupBlacklists.map(g => g.name + ': ' + g.description).join('\n')}`, { groupBlacklists });

        // TNIC API external check
        const tnic = await checkTnic(id);
        addCheck('External DBs', tnic.triggered, () => tnic.reason);
        
        // Xtracker
        const xtracker = await checkRegistry(id);
        addCheck('Xtracker check', xtracker.triggered, () => xtracker.reason);

        // Check if in TNI
        addCheck('TNI check', !groups.includes(1174414), () => 'User is not in TNI');
        // TODO rotector spidereye etc
        const status = failed > 0 ? 'declined' : warnings > 0 ? 'pending' : 'accepted';
        const reason = status === 'declined' ? `Failed ${failed} check(s).`
            : status === 'pending' ? `Pending review: ${warnings} warning(s).`
                : 'Passed all checks.';
        return { result: status === 'accepted', status, reason, checks: data, username, age: ageInDays, createdAt: Number.isFinite(accountAge) ? Math.floor(accountAge / 1000) : null };
    } catch (err) {
        console.error('[processPending] Failed:', err?.response?.data || err.message);
        throw err;
    }
}

module.exports = {
    Group,
    JoinRequest,
    processUser,
    User
};