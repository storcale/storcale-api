const axios = require('axios');

const base = 'https://api.cipherinteractive.dev/api/';

async function searchTnic(robloxId) {
    const response = await axios.get(base+"search/external", {
        params: { robloxId },
        headers: { 'x-api-key': process.env.TNIC_API_KEY },
        timeout: 15000,
    });
    return response.data;
}

async function checkTnic(robloxId) {
    let data;
    try {
        data = await searchTnic(robloxId);
    } catch (err) {
        console.error('[checkTnic] Failed:', err?.response?.data || err.message);
        return { triggered: true, reason: 'TNIC search failed, check this user manually.' };
    }

    const active = (data.entries || []).filter((e) => e.status === 'active');
    const lines = active.map((e) =>
        `**${e.division} / ${e.list}**: ${e.punishment}\nReason: ${e.reason || 'None given'}\nMatched by: ${e.matchedBy} | Ends: ${e.endText || e.end || 'N/A'}`
    );
    if (data.complete === false) lines.push('Search incomplete: some sources could not be checked.');

    return { triggered: lines.length > 0, reason: lines.join('\n\n') };
}

module.exports = { checkTnic };