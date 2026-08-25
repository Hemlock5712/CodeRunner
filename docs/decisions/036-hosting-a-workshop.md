# 036 — Hosting this for an actual workshop

Status: **Recommendation, nothing provisioned** — 2026-08-25

Fork-specific. Spike 5 of `context/coderunner-plan.md` in Workshop-Site.

## The shape of the problem

CodeRunner gives every student a Docker container with an editor, a JDK and a
Gradle cache. That single fact settles most of the hosting question before
cost enters it: this needs a machine that runs Docker and holds several
gigabytes of RAM per concurrent student. Vercel, Netlify, Pages and every other
place this project already deploys to are out. There is no serverless shape for
"thirty long-lived VS Code servers".

Upstream's own sizing, from `.env.example`:

| Students | RAM | Cores |
| --- | --- | --- |
| 3 to 5 | 16 GB | 4+ |
| 6 to 10 | 32 GB | 6+ |
| 10+ | 48 GB+ | 8+ |

About 2.5 GB per active student, and `CODE_MEMORY_LIMIT` defaults to 4096m.
Our image is slightly heavier than upstream's, roughly 5 GiB against 4.5, and
the JDK 25 baseline pushed `gradle.properties` up rather than down.

## The thing that actually decides it

**A workshop is an event, not a service.** Sizing from the roster gives the
wrong answer, because the roster is only present for a few hours on a few days
a year. An always-on VM large enough for a full session is paying for idle
capacity roughly 99% of the time, and the repo already ships the escape hatch:
`docs/operating/seasonal-teardown.md` exists precisely so the VM can be stopped
between seasons.

So the recommendation splits by occasion rather than by provider.

**For a session where everyone is in one room, run it on one machine in that
room.** A 32 GB workstation covers ten students with no cloud account, no
OAuth app, no domain and no bill. The failure mode is local networking, not
capacity, and it is the cheapest way to find out whether students like this at
all.

**For a session run remotely, bring up a large VM for the day and destroy it
after.** The Terraform in `deploy/terraform` provisions a `c4-standard-4` by
default; a session of thirty wants something closer to 8 vCPU and 64 GB, and
wants it for about six hours. Six hours of a large VM is a rounding error
against a month of a small one. `machine_type` is a variable, so this is a
`terraform.tfvars` edit rather than a fork of the deployment.

**Do not stand up an always-on instance until something needs it.** The only
real argument for one is students working between sessions, and that is a
demand we have no evidence of yet. It is also the option that quietly acquires
a domain, a TLS cert, an OAuth app, a backup policy and a person who has to
care about all of it.

## Two operational facts worth knowing before the day

**Demo mode is one workspace, not thirty.** `CODERUNNER_DEMO_MODE=1` bypasses
auth by minting a single synthetic user, `demo_admin_local_user`, with one
workspace behind it. It is the right way to show the thing on a projector and
the wrong way to run a class: everyone would be editing the same files. A real
session needs OAuth and an allowlist.

**Prefer Google over GitHub for student login.** Both providers are supported.
The audience is 11 to 18, and a school Google account is something they already
have, whereas making thirty GitHub accounts is the first hour of the workshop
gone. GitHub is still the right provider for mentors, since the team import
path wants it.

**Pre-pull the image and pre-warm the catalog.** The workspace image is about
5 GiB, and a first Gradle build inside a cold container downloads WPILib 2027
and Phoenix 6. Both are one-time costs that land at exactly the wrong moment if
they land at 9am with thirty people watching. The image bakes a primed Gradle
cache for the bundled starter, which covers most of it, but a module whose
vendordeps differ will still fetch. Start the VM the night before and load each
module once.

## Cost

Deliberately not quoted here. Cloud list prices move, this document does not,
and a stale number in a decision record is worse than no number. The shape is
what matters and the shape is stable:

- One room, one machine: no recurring cost.
- Event VM: hours of a large instance, a few times a year.
- Always-on: a small instance every hour of every month, plus disks and
  snapshots, for capacity used a few hours a year.

Price the middle option against the third before assuming the third is
simpler. Verify current rates against `deploy/terraform/vm.tf` and the
provider's calculator at the time of the decision.

## What would change this

If the mechanism modules ever become genuinely interactive, so that a student
working alone at home gets something a laptop cannot give them, the always-on
option starts earning its keep. Today they do not: see the telemetry finding in
[`035-wpilib-2027-java-25.md`](./035-wpilib-2027-java-25.md). Settle that
before settling this.
