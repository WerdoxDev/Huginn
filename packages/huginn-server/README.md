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
| `--online` | 60% | Keep this many simulated users online, including idle and do not disturb |
| `--interval` | 1000 | Milliseconds between completed batches. Use 0 for a static list |
| `--changes` | 10 | Random status changes per batch. About one in four swaps an online user with an offline user when possible |
| `--rename-every` | 5 | Change one random display name every N batches. Use 0 to disable |

For example, compare scrolling on a static list with frequent updates using the same accounts.

```sh
bun run dev:members --owner alice --members 5000 --online 4000 --interval 0
bun run dev:members --owner alice --members 5000 --online 4000 --interval 250 --changes 30
```

The simulator changes presence through the gateway's presence manager without opening thousands of connections. It writes display names directly to PostgreSQL and skips the profile route's gateway notifications. A rename may stay invisible in the member list until a refresh.

Ctrl+C stops the server and clears simulated presence. The guild, accounts, memberships and display name edits persist in PostgreSQL. Discard the development database to remove all fixture data.
