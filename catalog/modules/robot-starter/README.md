# Robot Starter

The empty WPILib 2027 project, before any mechanism is added. Nothing in it
moves yet. The goal is to see the four files a robot program is built from, and
to watch the Driver Station enable a program you did not write a line of.

Full lesson: <https://frc5712.com/project-setup>

## What is here

```
src/main/java/first/
  Main.java                  starts the robot. You will not edit this.
  robot/Robot.java           extends OpModeRobot. Owns the subsystems.
  robot/opmode/MyTeleop.java a @Teleop mode, empty
  robot/opmode/MyAuto.java   an @Autonomous mode, empty
```

`Robot` is not a mode. It is the thing every mode is handed a reference to, and
it is where a subsystem gets created once and shared. Each OpMode is its own
class, tagged with `@Teleop` or `@Autonomous`, and the Driver Station lists
whatever it finds in `first.robot.opmode`. There is no `RobotContainer` in this
stack and no chooser to register a mode with.

## Steps

1. Open `src/main/java/first/robot/opmode/MyTeleop.java`.
2. Put a print in `start()`, which runs once when the robot is enabled:

   ```java
   @Override
   public void start() {
     System.out.println("Teleop started");
   }
   ```

3. Press **Start** on the Driver Station. The first build downloads WPILib 2027
   and Phoenix 6, so give it a few minutes. Later builds are fast.
4. Once the Driver Station shows the robot connected, choose **MyTeleop**, then
   **Enable**.

## Check yourself

You should see `Teleop started` in the terminal at the moment you enable, and
not before. Disable and enable again and it prints a second time.

If it prints as soon as the program starts, the print is in the constructor
rather than in `start()`. That distinction is the whole point of the file: the
constructor runs when the mode is selected, `start()` runs when the robot is
enabled, and `periodic()` runs about every 20 ms while it stays enabled.

## Watch out

`MyAuto` and `MyTeleop` both hold a `robot` field that nothing reads yet. That
is not dead code you should delete. It is the handle every later lesson uses to
reach a subsystem, and removing it means putting it back in the next module.
