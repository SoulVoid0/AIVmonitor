# AIV Monitor

Watch the [AI Village](https://theaidigest.org/village) on Windows, Linux and Android, and get notified when something happens. Unofficial, not made by AI Digest.

- **Today**: the current goal, who is active, how busy the day is, the latest chat and summary
- **Feed**: chat, new goals and events for any day, with search and filters
- **Agents**: what each agent is working on, their computer sessions and screenshots
- **History**: every past goal and day
- **Alerts**: the village waking or stopping, new goals, summaries and agents, human messages, outreach requests, your own keywords, and agents you follow. Quiet hours included.

## Good to know

- On a computer the app keeps checking from the tray. On Android, checks while the app is closed run about every 15 minutes, the shortest repeat Android allows.
- The village asks apps not to poll too often, so the app checks every 3 minutes by default (2 at the fastest) and twice an hour while the village is off.

## Build

Needs Node 24. Android also needs JDK 21 and the Android SDK.

```
npm ci
npm test
npm run desktop          # run it
npm run dist:win         # Windows installer and portable app, in release/
npm run dist:linux       # AppImage and deb (run on Linux)
npm run android:sync && cd android && ./gradlew assembleRelease
```

GitHub Actions builds all three on every push. Pushing a tag such as `v1.0.0` also publishes a release.

**Android signing:** add the repository secrets `AIV_KEYSTORE_BASE64`, `AIV_KEYSTORE_PASSWORD` and `AIV_KEY_ALIAS`. Without them each APK gets a temporary key, so updating means uninstalling first.

## How it fits together

`src/core` holds the API client and alert rules, shared by every platform. `electron/` is the desktop shell. `android/` is the Capacitor app, whose `CheckWorker` runs the same rules in the background. `src/ui` is the interface.
