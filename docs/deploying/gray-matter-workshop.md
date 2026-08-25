---
sidebar_position: 5
title: Running the Gray Matter Workshop
---

# Running the Gray Matter Workshop

This is the fork-specific runbook: how to get the WPILib 2027 lessons in front
of yourself in ten minutes, and in front of a room of students after that.

Everything here assumes **Docker with the Compose plugin** and nothing else. No
Bun, no submodules, no JDK on the host. The toolchain lives in the workspace
image.

## What is different from upstream

Two of the three moving parts are ours.

| Part | Image or source | Why |
| --- | --- | --- |
| Workspace container | `ghcr.io/hemlock5712/coderunner-workspace:dev` | JDK 25, WPILib 2027 alpha, Commands v3, Phoenix 6 alpha |
| Control plane | `ghcr.io/mathewdunne/coderunner-control:latest` | Unchanged by the port; no reason to rebuild it |
| Lessons | `Hemlock5712/Workshop-Lessons` | Generated from the Workshop-Code branch chain |

`docker-compose.workshop.yml` wires those three together. Select it the same
way the production stack is selected, with `COMPOSE_FILE` in `.env`.

**A 2026 project will not build in this image.** WPILib 2026 pins Gradle 8.11,
which cannot run on a JDK 25 launcher at all. If someone imports a team project
from last season it will fail at Gradle startup with a JVM version message
rather than anything mentioning WPILib.

## Ten-minute look, on your own machine

Demo mode skips OAuth entirely. Use it to see the thing working, to check it on
a projector, or to decide whether it is worth setting up properly.

```bash
git clone -b wpilib-2027-java25 https://github.com/Hemlock5712/CodeRunner.git
cd CodeRunner

printf 'COMPOSE_FILE=docker-compose.yml:docker-compose.workshop.yml\n' > .env

CODERUNNER_DEMO_MODE=1 docker compose up
```

Then open <http://localhost:4000>.

**Demo mode is one shared workspace, not one per person.** It signs everyone in
as the same synthetic user, so two people editing at once are editing the same
files. That is fine for a demo and wrong for a class. See below.

## What to expect the first time

Two long waits, both once only, and both easy to mistake for a hang.

**The first `docker compose pull` moves several gigabytes.** The workspace image
carries a JDK, nine VS Code extensions and a primed Gradle cache. On a
conference-centre connection this is the thing that ruins a session, so do it
the night before.

**The first build inside a lesson takes minutes, not seconds.** The image ships
a Gradle cache primed from the starter project, which covers most of it, but a
module whose vendordeps differ still fetches from `frcmaven.wpi.edu` and CTRE.
Open each module you plan to teach once, let it build, and it stays fast after
that.

## Running it for a class

Demo mode will not do. Each student needs their own workspace, which means real
sign-in.

### 1. Register an OAuth app

Google and GitHub are both supported. **Prefer Google for students.** The
audience is 11 to 18 and a school Google account already exists, whereas
creating thirty GitHub accounts is the first hour of your workshop gone. Mentors
still want GitHub, because the team import path uses it.

Follow [OAuth Credentials](./oauth-credentials.md), then continue.

### 2. Fill in `.env`

```bash
cp .env.example .env
```

Set at least these, on top of the `COMPOSE_FILE` line above:

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.workshop.yml

# openssl rand -hex 32
BETTER_AUTH_SECRET=<random-string>

# The address students actually type. On a LAN this is the host's IP, and it
# has to match the OAuth callback exactly.
BETTER_AUTH_URL=http://192.168.1.50:4000

GOOGLE_CLIENT_ID=<...>
GOOGLE_CLIENT_SECRET=<...>

# Bootstraps you as an admin on first sign-in, with no exec steps.
CODERUNNER_ADMIN_EMAIL=you@yourteam.org
```

**On Linux or WSL2, also set `CODERUNNER_DOCKER_GID`.** The default of `0` is
right for Docker Desktop on macOS and native Windows, where the socket is
root-owned. Everywhere else the socket belongs to the `docker` group and the
control plane cannot start without the right gid:

```bash
stat -c '%g' /var/run/docker.sock
```

### 3. Allowlist the students

Sign-in is allowlisted, so a Google account alone is not enough. The container
ships a `coderunner` CLI, and it takes a whole domain, which for a school
saves you typing thirty addresses:

```bash
# Everyone at the school
docker compose exec control coderunner allowlist add yourschool.org

# Or one at a time
docker compose exec control coderunner allowlist add student@yourschool.org
```

`coderunner allowlist list` and `... remove` do the obvious things. Addresses in
`CODERUNNER_ADMIN_EMAIL` are added for you at startup, so you do not need to
allowlist yourself.

### 4. Start it

```bash
docker compose up -d
docker compose logs -f control
```

## Chromebooks

**Yes, as the student's machine.** That is the whole point of the thing.
Compilation, Gradle, the simulator and the editor all run in the container on
the server; the Chromebook only renders a web page and needs no Java, no VS
Code and no admin rights. A tablet with a keyboard works too.

**No, as the server.** Hosting needs Docker and roughly 2.5 GB of RAM per
active student. Docker inside ChromeOS means Linux (Crostini), which is a
container itself, and most school-managed Chromebooks have it disabled and 4 to
8 GB of RAM total. Host it on a real machine.

### The one thing that breaks, and it is quiet

**Gamepads need HTTPS.** `navigator.getGamepads()` is restricted to secure
contexts. On an insecure origin Chrome returns an empty array rather than
throwing, so the Driver Station simply lists no controllers and gives no reason
why.

`localhost` counts as a secure context. That is the trap: it works perfectly on
the machine you set it up on, then every Chromebook reaching
`http://192.168.1.50:4000` over the LAN silently has no controller. Everything
else, the editor, builds, the simulator, telemetry, is unaffected and works
fine over plain HTTP.

So if students only read, edit and build code, plain HTTP on a LAN is fine. If
anyone needs to drive a robot with a controller, the session needs HTTPS:

- **A real domain with automatic TLS.** The
  [Google Cloud deployment](./gcloud.md) puts Caddy in front and does this for
  you. For a remote session this is the path of least resistance, and it lines
  up with the event-shaped hosting in
  [`036-hosting-a-workshop.md`](https://github.com/Hemlock5712/CodeRunner/blob/wpilib-2027-java25/docs/decisions/036-hosting-a-workshop.md).
- **A tunnel** such as `cloudflared` or Tailscale Funnel, which gives you an
  HTTPS URL for a LAN-hosted server with no port forwarding and no certificate
  work. Not shipped with CodeRunner, but nothing here prevents it.
- **A self-signed certificate is the wrong answer on Chromebooks.** Managed
  devices make installing a private CA awkward or impossible, and a click-through
  warning in front of thirty students is its own kind of lesson.

Test this before the day, from an actual Chromebook, with an actual controller.
It is invisible from the host machine.

## Sizing the host

About 2.5 GB per active student, with `CODE_MEMORY_LIMIT` defaulting to 4096m.

| Students | RAM | Cores |
| --- | --- | --- |
| 3 to 5 | 16 GB | 4+ |
| 6 to 10 | 32 GB | 6+ |
| 10+ | 48 GB+ | 8+ |

If RAM is tight, lower `CODE_MEMORY_LIMIT` to `2048m` before lowering your
expectations of how many students fit.

For where to run it at all, and why an always-on cloud VM is usually the wrong
default for something that happens a few days a year, see
[`036-hosting-a-workshop.md`](https://github.com/Hemlock5712/CodeRunner/blob/wpilib-2027-java25/docs/decisions/036-hosting-a-workshop.md).

## What students will and will not see

Worth knowing before you stand in front of anyone.

`java-basics` is a `plain-java` module and is fully interactive. Press Run, read
the output, change a number, run it again.

**The `robot` modules compile and run but display nothing.** The teaching
branches publish no NetworkTables telemetry and model no simulation physics, so
the Driver Station enables a program with no observable behaviour and the
embedded AdvantageScope connects to an empty dashboard. They are worth using to
read, edit and compile real robot code. They are not yet worth using to watch a
mechanism respond.

That gap is closable and has been demonstrated on the `sim-mech-1-Mechanisms`
and `sim-mech-2-Commands` branches of Workshop-Code, which add both halves and
put the arm on its hard stop at -90 degrees under simulated gravity. Those
branches are not in the published catalog yet. See
[`035-wpilib-2027-java-25.md`](https://github.com/Hemlock5712/CodeRunner/blob/wpilib-2027-java25/docs/decisions/035-wpilib-2027-java-25.md).

## Using your own lessons instead

The catalog is a public GitHub repo, so swapping it is one line in
`docker-compose.workshop.yml` or `.env`:

```bash
LESSONS_CATALOG_REPO=YourOrg/YourLessons
```

Ours is generated rather than hand-written. `pnpm catalog` in
[Workshop-Site](https://github.com/Hemlock5712/Workshop-Site) exports each
Workshop-Code branch tip into a module directory and writes `modules.json`, so
the branches stay the single source of truth. Do not edit
`Hemlock5712/Workshop-Lessons` by hand; the next generation overwrites it.

## Troubleshooting

**Control plane exits at startup naming `FRC_*` variables.** Almost always the
Docker socket gid. Set `CODERUNNER_DOCKER_GID` as above.

**Everything is slow and the editor spins forever on Windows.** Bind mounts of
Windows paths cross the WSL2 boundary and cost per file operation, and the image
seeds thousands of files on first run. Demo mode already avoids this by keeping
`/config` on a named volume; for a real deployment, put the checkout inside the
WSL2 filesystem rather than under `/mnt/c`.

**A lesson will not build and the error mentions a JVM version.** That is a 2026
project in a 2027 image. Nothing to fix; the two stacks cannot share a
container.

**`docker compose pull` says the workspace image is not found.** GHCR packages
are private by default when Actions first pushes them. Make
`coderunner-workspace` public under
<https://github.com/orgs/Hemlock5712/packages>, or have each host
`docker login ghcr.io` with a token that can read packages.

**The Driver Station lists no controller.** Almost certainly the secure-context
rule above rather than the controller. Check whether the page is on HTTPS or
`localhost`; if it is plain HTTP on a LAN address, that is the cause.
