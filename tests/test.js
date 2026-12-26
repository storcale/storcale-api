const request = require("supertest"), app = require("../app"), fs = require("fs"), path = require("path");
const disconnectDb = require("../db/db.js").disconnectDB;
const results = [];
const logFilePath = path.join(__dirname, "../access.log");
const axios = require("axios");

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


function log(message) {
    const line = `[${new Date().toISOString()}] ${message}`;
    console.log(line);
    try { fs.appendFileSync(logFilePath, line + "\n"); }
    catch (err) { console.error("Failed to write log:", err); }
}

let agent;

beforeAll(async () => {
    await app.init();
    agent = request.agent(app).set("api-key", process.env.ADMIN_KEY);
}, 30000);

async function runTest(name, fn) {
    try {
        await fn();
        results.push({ name, passed: true });
    } catch (err) {
        results.push({ name, passed: false, error: err.message });
        throw err;
    }
}

afterAll(async () => {
    const failed = results.length === 0 || results.some(r => !r.passed);
    const logLine = (failed ? "Tests Failed" : "Tests Passed") + " | Details: " + results.map(r => r.passed ? `${r.name} - Passed` : `${r.name} - Failed: ${r.error}`).join(", ");
    log(logLine);

    try { await disconnectDb(); }
    catch (err) { console.error("Failed to disconnect from DB:", err.message); }

    if (agent && process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
        try {
            await agent.post("/api/admin/notify").send({
                title: process.env.NODE_ENV.toUpperCase() + (failed ? " : Tests Failed" : " : Tests Passed"),
                message: logLine,
                priority: failed ? "5" : "3",
                actions: [{ action: "view", label: "view logs", url: "https://storcale-api.omegadev.xyz/admin-ui/dashboard", clear: false }],
                click: "",
                email: ""
            }).expect(200);
        } catch (err) {
            console.error(`Failed to send notification: ${err.message}`);
        }
    }
});

describe("General", () => {

    test("Health: API up", async () => {
        await runTest("Health: API up", async () => {
            await request(app).get("/api/health").expect(200);
        });
    });

    test("Api key required", async () => {
        await runTest("Api key required", async () => {
            await request(app).get("/api/admin/logs").expect(401);
        });
    });

    test("Public route open", async () => {
        await runTest("Public route open", async () => {
            await request(app).get("/admin-ui/dashboard").expect(200);
        });
    });

});



describe("TNIV/DB", () => {

    describe("stats", () => {

        test("Get global stats", async () => {
            await runTest("Get global stats", async () => {
                await agent.get("/api/tniv/db/player/stats").expect(200).expect(res => {
                    if (typeof res.body.totalKills !== "number" || res.body.totalKills < 1) throw new Error("Missing kill statistics");
                });
            });
        }, 30000);

    });

    describe("match", () => {

        let sessionId = null;

        test("Get matches", async () => {
            await runTest("Get matches", async () => {
                await agent.get("/api/tniv/db/match").expect(200).expect(res => {
                    if (!Array.isArray(res.body.body)) throw new Error("Response does not contain matches");
                });
            });
        }, 30000);

        test("Add match", async () => {
            await runTest("Add match", async () => {
                const json = JSON.parse(fs.readFileSync(path.join(__dirname, "exampleMatch.json"), "utf8"));
                await agent.post("/api/tniv/db/match").send(json).expect(200).expect(res => {
                    if (!res.body || !res.body.code) throw new Error("Missing sessionId");
                    sessionId = res.body.code;
                });
            });
        }, 30000);

        test("Delete match", async () => {
            await runTest("Delete match", async () => {
                await agent.delete("/api/tniv/db/match").send({ sessionId }).expect(200);
            });
        }, 30000);

    });

});

describe("TNIV/Sheets", () => {

    describe("events", () => {

        test("get Events", async () => {
            await runTest("get Events", async () => {
                await agent.get("/api/tniv/sheets/events").expect(200).expect(res => {
                    if (!Array.isArray(res.body.main) || res.body.main.length === 0) throw new Error("Invalid events response");
                });
            });
        }, 30000);

        test("get Event Stats", async () => {
            await runTest("get Event Stats", async () => {
                await agent.get("/api/tniv/sheets/events/stats").expect(200).expect(res => {
                    if (!res.body || !res.body.stats || res.body.stats.EventCount < 1) throw new Error("Invalid event stats");
                });
            });
        }, 30000);

    });

});

describe("EIC/Case", () => {
    test("Add a Case", async () => {
        await runTest("Add a Case", async () => {
            const jason = JSON.parse('{"caseId": 0,"robloxUsername": "bacon", "robloxId": 1,"weaponMechanic": "lightsabers","active": true}');
            await agent.post("/api/eic/case").send(jason).expect(200)
        })
    })
    test("Get a Case", async () => {
        await runTest("Get a Case", async () => {
            await agent.get("/api/eic/case").query({ username: "bacon", robloxId: 1, caseId: 0 }).expect(200)
        })
    })
    test("Log a ban", async () => {
        await runTest("Log a ban", async () => {
            await agent.get("/api/eic/case").query({ caseId: 0, robloxId: 1, gameId: 67, groupId: 1 }).expect(200)
        })
    })
})

describe("TNIV/group", () => {

    if (process.env.NODE_ENV !== "github") {
        test("Past membercount", async () => {
            await runTest("June 2026 membercount", async () => {
                await agent.get("/api/tniv/group/membercount").query({ groupId: 3612873, year: 2026, month: 5 }).expect(200).expect(res => {
                    if (res.body.memberCount !== 79888) throw new Error("Unexpected memberCount");
                });
            });
        }, 30000);
    }

    test("Current membercount", async () => {
        await runTest("Current membercount", async () => {
            await agent.get("/api/tniv/group/membercount").query({ groupId: 3612873 }).expect(200).expect(res => {
                if (typeof res.body.memberCount !== "number") throw new Error("Response does not contain memberCount");
            });
        });
    }, 30000);
    describe("TNIV/group/internal", () => {
        test("Check Roblox API-KEY", async () => {
            await runTest("Check Roblox API-KEY", async () => {
                const response = await axios.post("https://apis.roblox.com/api-keys/v1/introspect", { apiKey: process.env.ROBLOX_API_KEY })
                expect(response.status).toBe(200);
                expect(response.data).toHaveProperty("enabled", true);
            });
        }, 30000);
        test("Get join requests", async () => {
            await runTest("Get join requests", async () => {
                const response = await agent.get("/api/tniv/group/internal/join-requests")
                expect(response.status).toBe(200);
            });
        });
    });
});

describe("EIC Cleanup", () => {
    test("Mark case inactive", async () => {
        await runTest("Mark case inactive", async () => {
            await agent.delete("/api/eic/case").query({ username: "bacon", robloxId: 1, caseId: 0, gameId: 67, groupId: 1 }).expect(200)
        })
    })
    test("Cleanup test case", async () => {
        await runTest("Cleanup test case", async () => {
            const Case = require(path.join(global.__basedir, 'db/schemas/eic/case.js'));
            const result = await Case.deleteOne({ caseId: 0 });
            expect(result.deletedCount).toBeLessThanOrEqual(1);
        });
    });
});

describe("External Case Registries", () => {
    test("Get cases from registry", async () => {
        await runTest("Get cases from registry", async () => {
            const RegistryCase = require(path.join(global.__basedir, 'utils/registry.js'));
            const caseInstance = new RegistryCase();
            const cases = await caseInstance.getCases();
            expect(Array.isArray(cases)).toBe(true);
        });
    });
    test("Get a specific case from registry", async () => {
        await runTest("Get cases from registry", async () => {
            const RegistryCase = require(path.join(global.__basedir, 'utils/registry.js'));
            const caseInstance = new RegistryCase(null, "1478099365", true); // goggybo
            const cases = await caseInstance.getCases();
            expect(cases[0].usernames).toBe("goggybo");
        });
    });
});
describe("ClanLabs", () => {
    test("Get blacklist for user", async () => {
        await runTest("Get blacklist for user", async () => {
            const { getBlacklist } = require(path.join(global.__basedir, 'utils/clanLabs.js'));
            const result = await getBlacklist("User", "1478099365"); // goggybo
            expect(result.name).toBe("goggybo");
        });
    });
    test("Get blacklist for group", async () => {
        await runTest("Get blacklist for group", async () => {
            const { getBlacklist } = require(path.join(global.__basedir, 'utils/clanLabs.js'));
            const result = await getBlacklist("Group", "35736046"); // Valax
            expect(result.name).toBe("Valax ’");
        });
    });
});

describe("xTracker", () => {
    test("Check registry", async () => {
        await runTest("Get xTracker registry case", async () => {
            const { checkRegistry } = require(path.join(global.__basedir, 'utils/xtracker.js'));
            const result = await checkRegistry("9605394244"); // random
            console.log(result)
            expect(result.triggered).toBe(true);
        });
        
    });
    /**test("Check ownership", async () => {
        await runTest("get xTracker cheat ownership case", async () => {
            const { checkOwnership } = require(path.join(global.__basedir, 'utils/xtracker.js'));
            const result = await checkOwnership("1247196944"); // random
            console.log(result)
            expect(result.triggered).toBe(true);
        });
    });
    */
});

describe("Join Requests", () => {
    test("Process and deny request", async () => {
        await runTest("Process and deny request", async () => {
            const { processUser } = require(path.join(global.__basedir, 'utils/group.js'));
            //const result = await processUser(4114861546);  // valax guy
            const result = await processUser(1478099365); // goggybo 
            expect(result)
            expect(result.result).toBe(false);

        });
    }, 30000);
    test("Process and accept request", async () => {
        await runTest("Process and accegetGroupBlacklistForUsergetGroupBlacklistForUserpt request", async () => {
            const { processUser } = require(path.join(global.__basedir, 'utils/group.js'));
            const result = await processUser(754278380); // me 
            expect(result)
            expect(result.result).toBe(true);

        });
    }, 30000);
});

describe("Internal/webhooks", () => {
    test("Create a webhook", async () => {
        await runTest("Create a webhook", async () => {
            const newWebhook = await agent.post("/api/admin/webhooks").send({
                name: "Test Webhook",
                code: "testWebhook",
                url: "https://example.com/webhook"
            }).expect(201).expect(res => {
                if (!res.body.webhook || res.body.webhook.code !== "testWebhook") throw new Error("Webhook not created correctly");
            });
        });
    });
    test("Delete a webhook", async () => {
        await runTest("Delete a webhook", async () => {
            const result = await agent.delete("/api/admin/webhooks").query({ code: "testWebhook" }).expect(200);
            expect(result.body.message).toBe("Webhook deleted successfully");
            const Webhook = require(path.join(global.__basedir, 'db/schemas/webhook.js'));
            const deletedWebhook = await Webhook.findOneAndDelete({ code: "testWebhook" });
            expect(deletedWebhook).toBeNull();
        });
    });
});