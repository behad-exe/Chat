fetch(
  "https://recent-messages.robotty.de/api/v2/recent-messages/g_ppy1?limit=20"
)
  .then(async (r) => {
    const j = await r.json();
    console.log("status", r.status);
    console.log("error", j.error, j.error_code);
    console.log("msgs", j.messages && j.messages.length);
  })
  .catch((e) => console.error(e));
