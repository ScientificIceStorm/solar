import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import 'sign_in_screen.dart';
import 'verification_screen.dart';

/// Ask for a reset link, or (opened from that link) choose a new password.
class ResetPasswordScreen extends StatefulWidget {
  const ResetPasswordScreen({super.key, this.forceRecoveryMode = false});

  static const routeName = '/reset-password';

  final bool forceRecoveryMode;

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  final TextEditingController _email = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final TextEditingController _confirm = TextEditingController();
  bool _loading = false;

  bool get _recovery =>
      widget.forceRecoveryMode ||
      SolarAppScope.of(context).isPasswordRecoveryActive;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _loading = true);
    try {
      await action();
    } on SolarApiException catch (error) {
      if (mounted) solarToast(context, error.userMessage);
    } on FormatException catch (error) {
      if (mounted) solarToast(context, error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() => _run(() async {
    await SolarAppScope.of(context).sendResetPassword(email: _email.text);
    if (!mounted) return;
    Navigator.of(context).pushReplacementNamed(
      VerificationScreen.routeName,
      arguments: VerificationDetails.resetPassword(email: _email.text.trim()),
    );
  });

  Future<void> _save() => _run(() async {
    await SolarAppScope.of(context).updateRecoveryPassword(
      newPassword: _password.text,
      confirmPassword: _confirm.text,
    );
    if (!mounted) return;
    solarToast(context, 'Password updated. Sign in with it now.');
    Navigator.of(
      context,
    ).pushNamedAndRemoveUntil(SignInScreen.routeName, (route) => false);
  });

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final recovery = _recovery;
    return SolarPage(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
        children: <Widget>[
          if (!recovery) const SolarBackHeader(),
          const SizedBox(height: 28),
          Text(
            recovery ? 'Choose a new password' : 'Reset your password',
            style: solarTitleStyle(ink),
          ),
          const SizedBox(height: 8),
          Text(
            recovery
                ? 'Use at least 8 characters.'
                : "Enter the email you signed up with and we'll send you a link.",
            style: TextStyle(color: ink.muted, fontSize: 15, height: 1.5),
          ),
          const SizedBox(height: 26),
          if (recovery) ...<Widget>[
            SolarField(
              label: 'New password',
              controller: _password,
              obscure: true,
            ),
            const SizedBox(height: 14),
            SolarField(
              label: 'Confirm password',
              controller: _confirm,
              obscure: true,
              onSubmitted: (_) => _save(),
            ),
          ] else
            SolarField(
              label: 'Email',
              controller: _email,
              hint: 'you@example.com',
              keyboardType: TextInputType.emailAddress,
              autofillHints: const <String>[AutofillHints.email],
              onSubmitted: (_) => _send(),
            ),
          const SizedBox(height: 24),
          SolarPillButton(
            label: recovery ? 'Save password' : 'Send reset link',
            loading: _loading,
            onTap: recovery ? _save : _send,
          ),
        ],
      ),
    );
  }
}
