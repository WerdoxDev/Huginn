# Channel member list simulator

Use a disposable development database with an existing user. Stop the regular server and run this from the repository root, replacing `alice` with that user's username.

```sh
cd packages/huginn-server
bun run dev:members --owner alice
```

The command starts the server using its usual environment. For a remote development database, verify the host printed by the startup guard before adding `--allow-remote`. Production and test mode are blocked.

Sign in as the owner, open **Member list demo (2000)** → **#general**, and show the member list. The owner is additional to the 2,000 simulated users. The same owner and guild name reuse the data. Changing the size selects a separate guild. Reserve those names for this simulator.

| Option | Default | Effect |
| --- | --- | --- |
| `--members` | 2000 | Create 1 to 10,000 passwordless users |
| `--online` | 60% | Initial and maximum number of online simulated users, including idle and do not disturb |
| `--interval` | 1000 | Milliseconds between completed batches. Use 0 for a static list |
| `--changes` | 10 | Random presence status and activity updates per batch. About one in four brings a user online or takes one offline |
| `--color-every` | 5 | Change the accent and banner colors of one random member every N batches. Use 0 to disable |
| `--no-sync` | off | Disable simulated member list subscriptions for a presence-only baseline |
| `--stats` | off | Refresh a live terminal dashboard every second, including during static runs |

The dashboard shows process CPU (100% per core), resident memory, JS heap usage and external memory. Each chart scales to its recent range. Peaks are sampled once per second. The Prisma table includes guild setup and server queries, with counts and timings for the latest sample, rolling minute and full run. P95 is a histogram estimate. Timer lag measures how late the dashboard refreshed.

For example, compare scrolling on a static list with frequent updates using the same accounts.

```sh
bun run dev:members --owner alice --members 5000 --online 4000 --interval 0 --stats
bun run dev:members --owner alice --members 5000 --online 4000 --interval 250 --changes 30 --stats
```

The simulator uses the gateway's presence manager to change presence status and to start, switch, or clear playing and listening activities. Profile color edits are saved to PostgreSQL and published through the gateway. The profile border uses the accent color.

Each online fixture subscribes to the first 100 rows of the first text channel, normally **#general**. The gateway authorizes each viewer, maintains its window, and serializes its updates in process. WebSocket transport and client rendering are outside this simulation. Fixtures release their subscriptions when they go offline.

Ctrl+C stops the server and clears simulated presence. The guild, accounts, memberships and profile colors persist in PostgreSQL. Discard the development database to remove all fixture data.
