StageGlow portable for Windows (64-bit)

Extract the entire ZIP into a writable folder, for example on the laptop.
Double-click Start-StageGlow.cmd. It opens http://localhost:8080 in your
default browser; if it does not, enter that address manually.
Keep the window open while using StageGlow. Press Ctrl+C in that window to
stop it. Do not run directly from inside the ZIP or from Program Files.

Your settings are stored in the data folder next to the executable. Back up
your configuration using Output & backup before updating or transferring it.
Uploaded projection pictures and videos are not included in that backup:
also copy data\visualisation-images and data\visualisation-videos.
To update, stop StageGlow and replace the executable and launcher, keeping
the data folder. The ZIP does not contain any rig or device settings.
The version appears at the bottom of the setup screen; alternatively run
stageglow.exe -version in a command prompt.

The launcher only accepts connections from this computer. USB output starts
disabled and blacked out; select the interface and COM port and commission
the physical rig before use. The appropriate USB serial driver may need to
be installed separately. Hardware output can remain active after a crash or
power loss; use a physical means to stop the lights.

If port 8080 is already in use, stop the other application before launching.
Select Browser device or StageGlow host under Inventory > Output & backup >
Audio input. For host capture refresh the list and choose a laptop input. Host
capture uses shared Windows audio and continues if the browser disconnects.
Mic must be enabled explicitly in Show. The browser microphone needs permission.
