import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show TextInputFormatter;

import '../../app/app_session_controller.dart';
import '../../app/solar_app_scope.dart';
import '../../app/solar_ios_companion_service.dart';
import '../../core/api_exception.dart';
import '../models/app_account.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import '../widgets/solar_links.dart';
import '../widgets/solar_season_menu.dart';
import '../widgets/solar_team_picker.dart';
import 'legal_screen.dart';
import 'onboarding_screen.dart';
import 'sign_in_screen.dart';

/// Profile and settings in one place: appearance, your name and team, the
/// season and competition the app follows, favorites, password, sign out.
class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  static const routeName = '/profile';

  @override
  Widget build(BuildContext context) {
    final controller = SolarAppScope.of(context);
    return AnimatedBuilder(
      animation: controller,
      builder: (context, _) {
        final account = controller.currentAccount;
        if (account == null) {
          return const SolarPage(child: SizedBox.shrink());
        }
        final ink = SolarInk.of(context);
        final name = account.fullName.trim().isEmpty
            ? 'Add your name'
            : account.fullName.trim();
        final initial = account.fullName.trim().isEmpty
            ? account.team.number.characters.first
            : account.fullName.trim().characters.first.toUpperCase();
        return SolarPage(
          collapsedTitle: 'Profile',
          child: ListView(
            physics: const BouncingScrollPhysics(
              parent: AlwaysScrollableScrollPhysics(),
            ),
            padding: const EdgeInsets.only(bottom: 48),
            children: <Widget>[
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 20),
                child: SolarBackHeader(),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 60,
                      height: 60,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: ink.on,
                        shape: BoxShape.circle,
                      ),
                      child: Text(
                        initial,
                        style: TextStyle(
                          color: ink.onInk,
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(name, style: solarTitleStyle(ink, size: 26)),
                          Text(
                            account.team.teamName.trim().isEmpty
                                ? account.team.number
                                : '${account.team.number} · ${account.team.teamName}',
                            style: TextStyle(color: ink.muted, fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              _Label('Appearance'),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: SolarSegments(
                  key: const ValueKey<String>('appearance'),
                  labels: const <String>['System', 'Light', 'Dark'],
                  selected: switch (controller.themeModePreference) {
                    AppThemeModePreference.light => 'Light',
                    AppThemeModePreference.dark => 'Dark',
                    AppThemeModePreference.system => 'System',
                  },
                  onSelected: (label) =>
                      controller.setThemeModePreference(switch (label) {
                        'Light' => AppThemeModePreference.light,
                        'Dark' => AppThemeModePreference.dark,
                        _ => AppThemeModePreference.system,
                      }),
                ),
              ),
              _Label('Account'),
              SolarRow(
                title: 'Name',
                trailing: _Value(account.fullName.trim()),
                onTap: () => _editName(context, controller, account),
              ),
              SolarRow(
                key: const ValueKey<String>('profile-team'),
                title: 'My team',
                trailing: _Value(account.team.number),
                onTap: () => _editTeam(context, controller, account),
              ),
              SolarRow(
                title: 'Favorites',
                trailing: _Value(
                  '${controller.favoriteTeamNumbers.length} '
                  'team${controller.favoriteTeamNumbers.length == 1 ? '' : 's'}',
                ),
                onTap: () => editSolarFavorites(context),
              ),
              if (controller.hasEmailAccount)
                SolarRow(
                  title: 'Password',
                  trailing: const _Value(''),
                  onTap: () => _editPassword(context, controller),
                ),
              _Label('Competition'),
              SolarRow(
                key: const ValueKey<String>('profile-grade'),
                title: 'Division',
                trailing: _Value(controller.gradeLevel),
                onTap: () => controller.setGradeLevel(
                  controller.gradeLevel == 'Middle School'
                      ? 'High School'
                      : 'Middle School',
                ),
              ),
              SolarSeasonMenu(
                selectedSeasonId: controller.preferredSeasonId,
                includeCurrent: true,
                loadSeasons: () => controller.fetchWorldSkillsSeasons(),
                onSelected: (seasonId) async {
                  try {
                    await controller.updatePreferredSeason(seasonId: seasonId);
                  } on SolarApiException catch (error) {
                    if (context.mounted) solarToast(context, error.userMessage);
                  }
                },
                builder: (context, open, loading, seasons) {
                  final selected = seasons
                      .where(
                        (season) => season.id == controller.preferredSeasonId,
                      )
                      .firstOrNull;
                  return SolarRow(
                    key: const ValueKey<String>('profile-season'),
                    title: 'Season',
                    subtitle:
                        selected?.name ??
                        (controller.preferredSeasonId == null
                            ? 'Current season'
                            : null),
                    trailing: loading
                        ? const SolarShimmer(
                            child: SolarBone(width: 48, height: 12),
                          )
                        : const Icon(Icons.keyboard_arrow_down_rounded),
                    onTap: open,
                  );
                },
              ),
              _Label('Match day'),
              SolarRow(
                key: const ValueKey<String>('profile-countdown'),
                title: 'Next match countdown',
                trailing: _Value(
                  controller.countMatchesUntilNext ? 'Matches' : 'Time',
                ),
                onTap: () => controller.setCountMatchesUntilNext(
                  !controller.countMatchesUntilNext,
                ),
              ),
              SolarRow(
                key: const ValueKey<String>('profile-adjust-delays'),
                title: 'Adjust for delays',
                subtitle: 'Move times and alerts when an event runs late',
                trailing: Switch.adaptive(
                  value: controller.adjustForDelays,
                  activeTrackColor: ink.on,
                  onChanged: solarHapticValue(controller.setAdjustForDelays),
                ),
              ),
              SolarRow(
                key: const ValueKey<String>('profile-offline'),
                title: 'Offline mode',
                subtitle:
                    controller.offlineMode && controller.offlineSavedAt != null
                    ? 'Saved at '
                          '${TimeOfDay.fromDateTime(controller.offlineSavedAt!).format(context)}'
                    : 'Keep your events on this phone',
                trailing: Switch.adaptive(
                  value: controller.offlineMode,
                  activeTrackColor: ink.on,
                  onChanged: solarHapticValue(controller.setOfflineMode),
                ),
              ),
              if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS)
                _LockScreenSection(controller: controller),
              if (!kReleaseMode)
                SolarRow(
                  title: 'Practice event',
                  subtitle: 'Fake matches for testing event day',
                  trailing: Switch.adaptive(
                    value: controller.developerScrimmageEnabled,
                    activeTrackColor: ink.on,
                    onChanged: controller.setDeveloperScrimmageEnabled,
                  ),
                ),
              _Label('About'),
              SolarRow(
                title: 'Privacy policy',
                trailing: const _Value(''),
                onTap: () => LegalScreen.open(context, SolarLegalPage.privacy),
              ),
              SolarRow(
                title: 'Terms',
                trailing: const _Value(''),
                onTap: () => LegalScreen.open(context, SolarLegalPage.terms),
              ),
              SolarRow(
                title: 'Contact us',
                trailing: const _Value(''),
                onTap: () => openSolarLink(context, solarContactUrl),
              ),
              const SizedBox(height: 14),
              if (controller.hasCloudAccounts && !controller.hasEmailAccount)
                _TextAction(
                  label: 'Sign in',
                  onTap: () =>
                      Navigator.of(context).pushNamed(SignInScreen.routeName),
                ),
              if (controller.hasEmailAccount)
                _TextAction(
                  key: const ValueKey<String>('profile-sign-out'),
                  label: 'Sign out',
                  onTap: () async {
                    await controller.signOut();
                    if (context.mounted) _startOver(context);
                  },
                ),
              _TextAction(
                key: const ValueKey<String>('profile-delete'),
                label: controller.hasEmailAccount
                    ? 'Delete account'
                    : 'Delete my data',
                red: true,
                onTap: () => _confirmDelete(context, controller),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
                child: Text(
                  'Made by 98601B. Results come from VEX Events. SolarScout '
                  "isn't affiliated with VEX Robotics or the REC Foundation.",
                  style: TextStyle(color: ink.muted, fontSize: 12, height: 1.5),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

void _startOver(BuildContext context) => Navigator.of(
  context,
).pushNamedAndRemoveUntil(OnboardingScreen.routeName, (route) => false);

void _confirmDelete(BuildContext context, AppSessionController controller) {
  final account = controller.hasEmailAccount;
  // This page goes away with the profile, so hold on to the way out.
  final navigator = Navigator.of(context);
  var deleting = false;
  showSolarSheet<void>(
    context,
    title: account ? 'Delete your account?' : 'Delete your data?',
    builder: (sheet) => StatefulBuilder(
      builder: (sheet, update) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            account
                ? 'Your account, name, team, the teams you follow and your '
                      "skills scores are gone for good. You can't undo this."
                : 'This clears your name, team, the teams you follow and your '
                      "skills scores from this phone. You can't undo it.",
            style: TextStyle(
              color: SolarInk.of(sheet).sub,
              fontSize: 15,
              height: 1.45,
            ),
          ),
          const SizedBox(height: 22),
          SolarPillButton(
            key: const ValueKey<String>('confirm-delete'),
            label: 'Delete',
            loading: deleting,
            onTap: () async {
              update(() => deleting = true);
              try {
                await controller.deleteAccount();
                unawaited(
                  navigator.pushNamedAndRemoveUntil(
                    OnboardingScreen.routeName,
                    (route) => false,
                  ),
                );
              } on FormatException catch (error) {
                if (!sheet.mounted) return;
                update(() => deleting = false);
                solarToast(sheet, error.message);
              } catch (_) {
                if (!sheet.mounted) return;
                update(() => deleting = false);
                solarToast(sheet, "That didn't work. Try again.");
              }
            },
          ),
          const SizedBox(height: 8),
          SolarPillButton(
            label: 'Cancel',
            primary: false,
            onTap: () => Navigator.of(sheet).pop(),
          ),
        ],
      ),
    ),
  );
}

/// A plain line of text you can tap, for signing out and deleting.
class _TextAction extends StatelessWidget {
  const _TextAction({
    required this.label,
    required this.onTap,
    this.red = false,
    super.key,
  });

  final String label;
  final VoidCallback onTap;
  final bool red;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Semantics(
        button: true,
        child: SolarPressable(
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            alignment: Alignment.centerLeft,
            child: Text(
              label,
              style: TextStyle(
                color: red ? ink.red : ink.ink,
                fontSize: 15,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

String _competitionLabel(AppCompetitionPreference value) => switch (value) {
  AppCompetitionPreference.vexV5 => 'VEX V5',
  AppCompetitionPreference.vexAI => 'VEX AI',
};

class _Label extends StatelessWidget {
  const _Label(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 26, 20, 6),
      child: Text(text, style: solarLabelStyle(SolarInk.of(context))),
    );
  }
}

class _Value extends StatelessWidget {
  const _Value(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (text.isNotEmpty)
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 160),
            child: Text(
              text,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: ink.muted, fontSize: 13),
            ),
          ),
        const SizedBox(width: 6),
        Icon(Icons.chevron_right_rounded, color: ink.muted, size: 18),
      ],
    );
  }
}

/// A bottom sheet in the minimal style with a title and content.
Future<T?> showSolarSheet<T>(
  BuildContext context, {
  required String title,
  required Widget Function(BuildContext context) builder,
}) {
  final ink = SolarInk.of(context);
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    backgroundColor: ink.bg,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (sheetContext) => Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.viewInsetsOf(sheetContext).bottom,
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(title, style: solarTitleStyle(ink, size: 26)),
              const SizedBox(height: 16),
              builder(sheetContext),
            ],
          ),
        ),
      ),
    ),
  );
}

Future<void> _guard(
  BuildContext context,
  Future<void> Function() action,
) async {
  try {
    await action();
    if (context.mounted) Navigator.of(context).pop();
  } on SolarApiException catch (error) {
    if (context.mounted) solarToast(context, error.userMessage);
  } on FormatException catch (error) {
    if (context.mounted) solarToast(context, error.message);
  } on StateError catch (error) {
    if (context.mounted) solarToast(context, error.message);
  }
}

void _editName(
  BuildContext context,
  AppSessionController controller,
  AppAccount account,
) {
  final field = TextEditingController(text: account.fullName);
  showSolarSheet<void>(
    context,
    title: 'Your name',
    builder: (sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SolarBigField(
          label: 'Name',
          hint: 'First name',
          controller: field,
          autofocus: true,
          size: 36,
          action: TextInputAction.done,
          capitalization: TextCapitalization.words,
          autofillHints: const <String>[AutofillHints.name],
        ),
        const SizedBox(height: 26),
        SolarPillButton(
          label: 'Save',
          onTap: () => _guard(
            sheet,
            () => controller.updateProfile(fullName: field.text),
          ),
        ),
      ],
    ),
  );
}

void _editTeam(
  BuildContext context,
  AppSessionController controller,
  AppAccount account,
) {
  final field = TextEditingController(text: account.team.number);
  showSolarSheet<void>(
    context,
    title: 'My team',
    builder: (sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SolarBigField(
          label: 'Team number',
          hint: '98601B',
          controller: field,
          autofocus: true,
          size: 48,
          action: TextInputAction.done,
          capitalization: TextCapitalization.characters,
          formatters: const <TextInputFormatter>[SolarTeamNumberFormatter()],
        ),
        const SizedBox(height: 26),
        SolarPillButton(
          label: 'Save',
          onTap: () => _guard(
            sheet,
            () => controller.updateTeam(teamNumber: field.text),
          ),
        ),
      ],
    ),
  );
}

void _editPassword(BuildContext context, AppSessionController controller) {
  final current = TextEditingController();
  final next = TextEditingController();
  final confirm = TextEditingController();
  showSolarSheet<void>(
    context,
    title: 'Change password',
    builder: (sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SolarField(
          label: 'Current password',
          controller: current,
          obscure: true,
        ),
        const SizedBox(height: 12),
        SolarField(label: 'New password', controller: next, obscure: true),
        const SizedBox(height: 12),
        SolarField(
          label: 'Confirm new password',
          controller: confirm,
          obscure: true,
        ),
        const SizedBox(height: 18),
        SolarPillButton(
          label: 'Save',
          onTap: () => _guard(
            sheet,
            () => controller.updatePassword(
              currentPassword: current.text,
              newPassword: next.text,
              confirmPassword: confirm.text,
            ),
          ),
        ),
      ],
    ),
  );
}

/// The teams you follow, in a sheet. Changes save when it closes.
Future<void> editSolarFavorites(BuildContext context) async {
  final controller = SolarAppScope.of(context);
  final input = TextEditingController();
  var teams = controller.favoriteTeamNumbers;
  await showSolarSheet<void>(
    context,
    title: 'Teams you follow',
    builder: (sheet) => StatefulBuilder(
      builder: (sheet, update) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Swipe sideways on your home page to see them.',
            style: TextStyle(color: SolarInk.of(sheet).muted, fontSize: 14),
          ),
          const SizedBox(height: 22),
          SolarTeamPicker(
            teams: teams,
            input: input,
            autofocus: true,
            onChanged: (next) => update(() => teams = next),
          ),
          const SizedBox(height: 26),
          SolarPillButton(
            key: const ValueKey<String>('favorites-done'),
            label: 'Done',
            onTap: () => Navigator.of(sheet).pop(),
          ),
        ],
      ),
    ),
  );
  final typed = input.text.trim();
  await controller.setFavoriteTeamNumbers(<String>[
    ...teams,
    if (typed.isNotEmpty) typed,
  ]);
  await controller.setFollowMode(AppFollowMode.multi);
}

void _pickCompetition(BuildContext context, AppSessionController controller) {
  showSolarSheet<void>(
    context,
    title: 'Program',
    builder: (sheet) => Column(
      children: <Widget>[
        for (final value in AppCompetitionPreference.values)
          SolarRow(
            padding: EdgeInsets.zero,
            title: _competitionLabel(value),
            trailing: value == controller.competitionPreference
                ? Icon(Icons.check_rounded, color: SolarInk.of(sheet).ink)
                : null,
            onTap: () =>
                _guard(sheet, () => controller.setCompetitionPreference(value)),
          ),
      ],
    ),
  );
}

/// Live Activity, notifications and widgets: what iOS allows, a switch for
/// the Live Activity, a preview, and how to add widgets.
class _LockScreenSection extends StatefulWidget {
  const _LockScreenSection({required this.controller});

  final AppSessionController controller;

  @override
  State<_LockScreenSection> createState() => _LockScreenSectionState();
}

class _LockScreenSectionState extends State<_LockScreenSection>
    with WidgetsBindingObserver {
  SolarCompanionStatus? _status;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // Back from iOS Settings: show what changed.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  Future<void> _load() async {
    final status = await widget.controller.companionStatus();
    if (mounted) setState(() => _status = status);
  }

  Future<void> _preview() async {
    final shown = await widget.controller.previewLiveActivity();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          shown
              ? 'Lock your phone to see it. It goes away in a minute.'
              : 'Turn on Live Activities for SolarScout in Settings first.',
        ),
      ),
    );
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final controller = widget.controller;
    final status = _status;
    final blocked = status != null && !status.liveActivitiesAllowed;
    final notificationsOff = status != null && status.notifications == 'denied';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _Label('Lock screen & widgets'),
        if (status == null || status.supported) ...<Widget>[
          SolarRow(
            key: const ValueKey<String>('profile-live-activity'),
            title: 'Live Activity',
            subtitle: blocked
                ? 'Off in iOS Settings · tap to turn on'
                : 'Your next match on the lock screen and Dynamic Island '
                      'on event days',
            onTap: blocked ? controller.openSystemSettings : null,
            trailing: Switch.adaptive(
              value: controller.liveActivities && !blocked,
              activeTrackColor: ink.on,
              onChanged: solarHapticValue(
                blocked
                    ? (_) => controller.openSystemSettings()
                    : controller.setLiveActivities,
              ),
            ),
          ),
          SolarRow(
            title: 'Preview Live Activity',
            trailing: const _Value(''),
            onTap: _preview,
          ),
        ],
        SolarRow(
          title: 'Match alerts',
          subtitle: notificationsOff
              ? 'Off in iOS Settings · tap to turn on'
              : '10 and 5 minutes before each match',
          trailing: _Value(
            status == null
                ? ''
                : notificationsOff
                ? 'Off'
                : 'On',
          ),
          onTap: controller.openSystemSettings,
        ),
        SolarRow(
          title: 'Add widgets',
          trailing: const _Value(''),
          onTap: () => _widgetHelp(context),
        ),
      ],
    );
  }
}

void _widgetHelp(BuildContext context) {
  final ink = SolarInk.of(context);
  Widget step(String n, String text) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        SizedBox(
          width: 24,
          child: Text(
            n,
            style: TextStyle(color: ink.muted, fontWeight: FontWeight.w600),
          ),
        ),
        Expanded(
          child: Text(
            text,
            style: TextStyle(color: ink.ink, fontSize: 15, height: 1.35),
          ),
        ),
      ],
    ),
  );
  showSolarSheet<void>(
    context,
    title: 'Add widgets',
    builder: (sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        step(
          '1',
          'Touch and hold an empty spot on your Home Screen until the apps jiggle.',
        ),
        step('2', 'Tap Edit in the top corner, then Add Widget.'),
        step('3', 'Search for SolarScout, pick a size and tap Add Widget.'),
        step(
          '4',
          'For the lock screen: touch and hold the lock screen, tap Customize, then tap the area under the time.',
        ),
      ],
    ),
  );
}
