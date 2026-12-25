# Maintaining the repository

## GitHub settings

These need repository admin access.

1. **About** (gear icon on the repository page):
   - Description: `Scouting and match data for VEX V5 Robotics Competition teams`
   - Website: `https://skyloft.tech`
   - Topics: `vex-robotics` `vrc` `flutter` `dart` `computer-vision`
     `robotics` `robotics-scouting`
2. **Settings → General → Social preview:** upload `docs/images/banner.png`.
3. **Settings → Code security:** enable private vulnerability reporting (used by
   `SECURITY.md`), secret scanning and push protection.
4. **Settings → Branches:** protect `main` and require pull request reviews.
5. Discussions are optional. If you turn them on, add a link to
   `.github/ISSUE_TEMPLATE/config.yml`.

Never delete or protect-with-reviews the `solar-score-data` branch: the website
reads it and a scheduled workflow pushes to it.

## License

No license file has been added yet. Before adding one:

- **Every author has to agree.** The history includes work by several people
  (`git shortlog -sn`). Get a written yes, for example on an issue.
- **The detector models matter.** The YOLO11 detectors are Ultralytics-based and
  credited as AGPL-3.0, and they are served by the site. AGPL-3.0 for the whole
  project is the simplest consistent choice. A permissive license such as MIT
  would need the model files clearly excluded, and advice on whether that is
  enough.
- **Some material isn't ours to license:** VEX field CAD renders in
  `assets/field/`, match footage and clips in `site/scoutvision/`, RobotEvents
  data in `deploy/seed/`, and the background photos `site/solar-photo.jpg` and
  `site/solar-aurora.jpg`, which the credits page does not list yet.

To adopt AGPL-3.0 once agreed:

```sh
cp site/licenses/agpl-3.0.txt LICENSE
```

Then update the License section of the README.

## Releasing v1.0.0

1. Merge or close the open pull requests that should be part of it.
2. Settle the license.
3. Check that `version` in `pubspec.yaml` matches, and date the entry in
   `CHANGELOG.md`.
4. Run all checks on `main`, and build the Android and iOS apps.
5. Tag and publish:

```sh
git tag -a v1.0.0 -m "Solar 1.0.0"
git push origin v1.0.0
```

Then create the release from that tag on GitHub, using the changelog entry.

## Branches

Delete branches after merging (**Settings → General → Automatically delete head
branches**).
