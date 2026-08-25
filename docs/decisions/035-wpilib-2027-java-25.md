# 035 — WPILib 2027 alpha and Java 25 in the workspace image

Status: **In progress (spike)** — 2026-08-25

Fork-specific. Supersedes the toolchain half of
[`012-v2-code-image.md`](./012-v2-code-image.md).

## Context

This fork exists to host the Gray Matter Workshop curriculum, which teaches the
WPILib 2027 alpha stack: `org.wpilib.*` packages, Commands v3, OpModes instead
of `RobotContainer`, Phoenix 6 alpha, and SystemCore rather than the roboRIO.
Upstream's workspace image cannot run any of it.

The gap is not a version skew that a build arg papers over. It is a floor in
both directions:

- WPILib 2027 compiles at `sourceCompatibility = VERSION_25`. JDK 17 cannot
  compile it.
- WPILib 2027 ships a Gradle 9.4.1 wrapper. WPILib 2026 pins Gradle 8.11, and
  Gradle 8.x cannot **run** on a JDK 25 launcher at all.

So one image serves one stack. There is no arrangement in which the bundled
2026 AdvantageKit starter and a 2027 lesson module both build in the same
container, and any attempt to keep both is wasted effort.

A third failure is quieter and would have been mistaken for broken lessons:
`redhat.java` 1.38 predates Java 25, so JDT LS marks every 2027 source file as
a syntax error before Gradle is ever invoked. A student would see red
squiggles on untouched generated code.

## What was verified before changing anything

The upstream simulation pipeline was the real risk. `run-sim.sh` runs
`simulateExternalJavaRelease`, reads `build/sim/release_java.json`, and
`sim-headless.init.gradle` calls `wpi.sim.addWebsocketsServer()` to enable the
web Driver Station. If the 2027 GradleRIO had renamed any of that, the port
would have meant rewriting the runner, not bumping a JDK.

Read out of `GradleRIO-2027.0.0-alpha-6.jar` directly:

- `simulateExternalJavaDebug` / `simulateExternalJavaRelease` — unchanged.
- `sim/debug_java.json` / `sim/release_java.json` — unchanged.
- `SimulationExtension.addWebsocketsServer()` — still present, alongside
  `addGui()`, `addDriverstation()` and the `simulationDebug` /
  `simulationRelease` configurations the init script edits.

The class moved from `edu.wpi.first.gradlerio.*` to `org.wpilib.gradlerio.*`,
but nothing in CodeRunner names it. The runner and the init script needed no
changes.

Artifact availability for `linuxx86-64`, checked over the network:

| Artifact | Result |
| --- | --- |
| `org.wpilib:GradleRIO:2027.0.0-alpha-6` on the Gradle Plugin Portal | present |
| `org.wpilib:commands3-java` on `frcmaven/release-2027` | present |
| `halsim_ws_server-2027.0.0-alpha-6-linuxx86-64` | present |
| `hal-cpp-2027.0.0-alpha-6-linuxx86-64` | present |
| `com.ctre.phoenix6:wpiapi-java:26.50.0-alpha-1` | present |
| `simProTalonFX`, `simProCANcoder`, `api-cpp-sim`, `tools-sim` (`linuxx86-64`) | present |

That last row is what makes the lessons worth hosting. The workshop mechanisms
are a TalonFX arm with a remote CANcoder and a two-motor flywheel; CTRE
publishes Linux x64 software-sim natives for all of them on the alpha, so a
student pressing a button should see the arm move in AdvantageScope rather than
nothing at all.

`frcmaven/artifactory/release` (the 2026 repo) 404s for the alpha. GradleRIO
2027 declares `release-2027` and `development-2027` itself, so no project needs
to add a repository.

## Decision

**Move the workspace image to JDK 25 and the 2027 alpha toolchain, and give up
on running 2026 projects in it.**

1. `containers/code/Dockerfile` installs Temurin 25.0.4.1+1. `JAVA_HOME` points
   at `/usr/lib/jvm/current`, a version-agnostic symlink, so the next bump is
   one line and nothing downstream encodes a major version. The old
   `/usr/lib/jvm/jdk-17` name is gone.
2. `WPILIB_EXT_VERSION` moves to `2027.0.0-alpha-6`; `redhat.java` moves to
   `1.55.0`, the newest non-prerelease build on Open VSX, and the vscjava
   extensions move with it so the Java pack stays internally consistent.
3. `catalog/modules/robot-starter` is replaced by the bare generated 2027
   project from Workshop-Code `main`: `first.robot`, Commands v3, Phoenix 6
   alpha, Gradle 9.4.1. The AdvantageKit vendordep and its licence file are
   gone. AdvantageKit is not used anywhere in this curriculum.
4. A `Workspace image` workflow builds the image on every touch of
   `containers/code/` or `catalog/`, then asserts inside it: the JDK reports
   25, `JAVA_HOME` resolves through the symlink, and the primed Gradle cache
   holds both `org.wpilib` and `com.ctre.phoenix6` modules.

## Why the CI job is the deliverable, not a nicety

The Dockerfile primes the Gradle cache by running `./gradlew build` against the
bundled starter as user `abc`. That single step is the entire spike: a green
build means WPILib 2027 alpha, Commands v3 and the Phoenix 6 alpha vendordep
all resolve and compile on JDK 25 from inside the container. Nothing short of
running it proves that, and the machine this port was written on has no Docker.
So the assertion lives in CI rather than in a developer's shell.

## The package name is not a problem

CodeRunner's docs describe robot modules as `src/main/java/frc/robot/...`, and
the curriculum uses `first.robot`. The control plane turns out not to care.
`imports.ts` gates a team import on one thing, `build.gradle` at the project
root, and copies directories verbatim otherwise. The only `frc.robot` strings
in the repo are in test fixtures that write their own synthetic trees and in
archived decision records. No runtime path is affected.

## Consequences

- **The image is single-stack.** A 2026 project imported by a team will fail to
  build, and it will fail at Gradle startup with a JVM version message rather
  than anything about WPILib. Worth a clear error before this is put in front
  of students.
- **`gradle.properties` memory was raised** from 384m/192m to 768m/384m on the
  reasoning that Gradle 9.4 on JDK 25 carries a larger baseline than Gradle
  8.11 on 17. That is reasoning, not measurement. The first real build should
  replace it with a number.
- **Phoenix 6 binaries now sit in the published image.** Everything else
  bundled is BSD-3-Clause, MIT, EPL or GPL. See the open question in
  [`../legal/licenses.md`](../legal/licenses.md); resolve it before publishing
  an image publicly.
- **Simulation runs. It shows a student nothing.** See below; this is the
  finding that matters most and it is not about the image.

## One defect the smoke test found

`run-sim.sh` phase 2 deliberately bypasses GradleRIO's `simulateJava` task and
`exec java -jar`s the shadow jar itself. That also bypasses the JVM arguments
GradleRIO attaches to that task, which nobody noticed on JDK 17 because they
were nearly all no-ops there. On JDK 25 the first WPILib JNI load prints
`WARNING: A restricted method in java.lang.System has been called`, and the
warning states its own deadline: restricted methods are blocked in a future
release. The two `--add-opens` GradleRIO passes were missing too, so anything
reflecting into `java.lang` or `jdk.internal.vm` would have failed at run time
rather than at build time.

`run-sim.sh` now passes `--enable-native-access=ALL-UNNAMED` and both
`--add-opens` ahead of `ROBOT_SIM_JVMARGS`, so a caller can still override
memory settings. CI asserts the warning is absent. This particular fix cannot
go upstream unchanged: `--enable-native-access` is not a recognised option
before JDK 24, so upstream's JDK 17 image would refuse to start.

## Upstreaming

Steps 1 and 2 are close to a contribution upstream: parameterising the JDK
properly and taking `JAVA_HOME` off a version-numbered path costs upstream
nothing and lets any alpha team build their own image. Steps 3 and 4 are ours.
Offer the first half as a PR rather than carrying it as fork drift.


## Spike 2, answered: the modules run and display nothing

The image was never the constraint. Two independent gaps in the curriculum code
are, and both were found by running it rather than reading it.

**Nothing is published to NetworkTables.** CI runs `mech-2-Commands`, the first
branch with buttons bound to mechanism commands, and lists every NT topic the
program announces. The result is eleven topics, and all eleven are WPILib's own
boilerplate:

```
/.schema/struct:ControlWord   /FMSInfo/GameData        /FMSInfo/MatchType
/FMSInfo/.type                /FMSInfo/IsRedAlliance   /FMSInfo/OpMode
/FMSInfo/ControlWord          /FMSInfo/MatchNumber     /FMSInfo/ReplayNumber
/FMSInfo/EventName            /FMSInfo/StationNumber
```

No arm angle, no flywheel speed, no applied voltage. The embedded
AdvantageScope reads NT4, so it would connect successfully and plot an empty
dashboard. Grepping the whole `mech-*` chain for `SmartDashboard`,
`NetworkTable`, `@Logged`, `Shuffleboard` or `SignalLogger` returns one hit:
two `DataLogManager.log` text lines in `mech-6-StateBased`. Nothing plottable
anywhere.

**Nothing is simulated either.** The same grep for `getSimState`,
`simulationPeriodic`, `DCMotorSim`, `SingleJointedArmSim` or `FlywheelSim`
returns nothing at all. Phoenix 6 publishes Linux x64 software-sim natives for
the TalonFX and the CANcoder, and they resolve and load, but a Phoenix sim
device only moves if the robot code feeds its `SimState` from a physics model.
No branch does. So even after telemetry is added, positions would read zero
forever.

The two compound. Telemetry without physics plots flat lines; physics without
telemetry moves invisibly. Both are needed and neither exists.

### What this means

The `robot` modules today are an editor with a compile button and a Driver
Station that enables a program with no observable behaviour. That is precisely
the outcome `context/coderunner-plan.md` predicted and called "a much smaller
win". It is still a real win for the reading-and-compiling lessons, which is
most of Workshop 2, and it is worth nothing for `/pid-control`,
`/motion-magic` or anything that depends on watching a mechanism respond.

Three ways forward, and the choice is a curriculum decision rather than an
infrastructure one:

1. **Add telemetry and sim physics to the branches.** Highest value and the
   only option that makes the browser lessons genuinely interactive. It also
   changes the teaching artifact, and every branch is rebased on the alpha
   already, so the cost is ongoing rather than one-off.
2. **Add both as a sim-only overlay applied by the catalog generator.** Keeps
   the branches clean and the bench code honest. It splits what a student sees
   in the browser from what they see on the site, which is the duplication trap
   CLAUDE.md names twice.
3. **Ship the modules as read-and-compile and say so.** Cheapest, honest, and
   leaves `plain-java` as the only fully interactive part of the course.

Option 1 for `mech-1` and `mech-2` alone would prove the idea at a bounded
cost. Nothing further should be built here until that call is made.

## The gap is closable, and that is now measured

`sim-mech-1-Mechanisms` and `sim-mech-2-Commands` on Workshop-Code branch off
the real tips and add the two missing halves. They are deliberately **not** on
the teaching chain: the site embeds `mech-*` live through `GitHubContent`, so
editing one would change a published lesson before anyone had reviewed it.

Each mechanism gained two members. `log()` publishes position, velocity and
applied voltage under one prefix per mechanism. `simulationPeriodic(double)`
feeds a WPILib physics model from the voltage Phoenix reports, then writes the
result back into the `TalonFXSimState` and `CANcoderSimState`. `Robot` calls
both, and `simulationPeriodic` never runs on hardware.

CI now probes both branches in turn and prints them side by side:

| branch | topics | mechanism topics |
| --- | --- | --- |
| `mech-2-Commands` | 11 | 0 |
| `sim-mech-2-Commands` | 16 | 5 |

```
/SmartDashboard/Arm/Applied Voltage        double   0.000     0.000
/SmartDashboard/Arm/Position (deg)         double  -90.000   -90.000
/SmartDashboard/Arm/Velocity (deg per s)   double   0.000     0.000
/SmartDashboard/Flywheel/Applied Voltage   double   0.000     0.000
/SmartDashboard/Flywheel/Velocity (RPM)    double   0.000     0.000
```

**The assertion is the resting angle, not the topic count.** A topic can exist
and still be dead. Without a physics model the CANcoder reads `0.000` whatever
the code commands; with one the arm settles at **-90 degrees**, on its bottom
hard stop, held there by simulated gravity. That is observable with the robot
disabled, so the check needs no enable, no OpMode selection and no gamepad. The
remaining zeroes are correct: nothing is commanding voltage while disabled.

Two notes for whoever takes this further.

**The physical numbers are plausible, not measured.** Gearing, arm length,
mass, and the moment of inertia derived from them. They are a stand-in and the
first thing to correct if these branches graduate.

**`log()` reads the Phoenix signals directly rather than through getters.**
`getPosition` and `isAtTarget` are what `mech-4-ReadingState` exists to teach,
and adding them at mech-1 would pre-empt a later lesson for the sake of
telemetry.

### API notes for the 2027 alpha

Everything was verified against the shipped jars rather than recalled, which
caught one rename that would otherwise have looked like a working guess:

- `LinearSystemId` **no longer exists**. The plant factories are on
  `org.wpilib.math.system.Models`, for example
  `Models.flywheelFromPhysicalConstants(DCMotor, J, gearing)`.
- `DCMotor` is `org.wpilib.math.system.DCMotor`, not `...system.plant.DCMotor`.
- `OpModeRobot` does expose `simulationInit()` and `simulationPeriodic()`.
- `Mechanism` has **no** `periodic()` hook, so per-loop work is an ordinary
  method that `Robot` calls.
