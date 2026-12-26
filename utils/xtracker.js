const base = "https://api.xtracker.xyz/api/"
const registry = base + "registry/user?id="
const ownership = base + "ownership/user?id="

async function checkRegistry(robloxId) {
    const registryResponse = await fetch(registry + robloxId, {
        headers: { "Authorization": process.env.XTRACKER_API_KEY },
    });
    if(registryResponse.status == 404) {
        return { triggered: false, reason: "User not found in xTracker registry" };
    }
    if(registryResponse.status != 200) {
        throw new Error("Error fetching xTracker registry data: " + registryResponse.statusText);
    }
    const data = await registryResponse.json();
    return {triggered: true, reason: "User found in xTracker registry", data}
}
// TODO fix
/** 
async function checkOwnership(robloxId) {
    const registryResponse = await fetch(ownership + robloxId, {
        headers: { "Authorization": process.env.XTRACKER_API_KEY },
    });
    console.log("xTracker ownership response:", registryResponse);
    if(registryResponse.status == 404) {
        return { triggered: false, reason: "User not found in xTracker cheat ownership" };
    }
    if(registryResponse.status != 200) {
        throw new Error("Error fetching xTracker cheat ownership data: " + registryResponse.statusText);
    }
    const data = await registryResponse.json();
    return {triggered: true, reason: "User found in xTracker cheat ownership", data}
}
*/
module.exports = { checkRegistry };