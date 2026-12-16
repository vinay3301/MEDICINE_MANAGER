# Android app

Native Kotlin application using Jetpack Glance for the home-screen widget.

This is currently a build scaffold and placeholder widget. Next:
- secure sign-in and admin/viewer role handling;
- encrypted local session storage and cached read-only snapshot;
- periodic sync using WorkManager;
- local refill notifications on each device;
- widget refresh after successful sync;
- offline and stale-data indicators.

Never embed an admin secret or family-wide write token in the APK.
