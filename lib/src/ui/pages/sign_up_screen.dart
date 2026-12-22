import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import 'sign_in_screen.dart';
import 'verification_screen.dart';

class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  static const routeName = '/sign-up';

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final TextEditingController _name = TextEditingController();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _team = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final TextEditingController _confirm = TextEditingController();
  bool _loading = false;

  @override
  void dispose() {
    for (final c in <TextEditingController>[
      _name,
      _email,
      _team,
      _password,
      _confirm,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _signUp() async {
    setState(() => _loading = true);
    try {
      await SolarAppScope.of(context).signUp(
        fullName: _name.text,
        email: _email.text,
        teamNumber: _team.text,
        password: _password.text,
        confirmPassword: _confirm.text,
      );
      if (!mounted) return;
      Navigator.of(context).pushReplacementNamed(
        VerificationScreen.routeName,
        arguments: VerificationDetails.signUp(email: _email.text.trim()),
      );
    } on SolarApiException catch (error) {
      if (mounted) solarToast(context, error.userMessage);
    } on FormatException catch (error) {
      if (mounted) solarToast(context, error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarPage(
      child: AutofillGroup(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
          children: <Widget>[
            const SolarBackHeader(),
            const SizedBox(height: 28),
            Text('Create your account', style: solarTitleStyle(ink)),
            const SizedBox(height: 8),
            Text(
              'Your team and favorites follow you to any device.',
              style: TextStyle(color: ink.muted, fontSize: 15),
            ),
            const SizedBox(height: 26),
            SolarField(
              label: 'Name',
              controller: _name,
              hint: 'What should we call you?',
              textCapitalization: TextCapitalization.words,
              autofillHints: const <String>[AutofillHints.name],
            ),
            const SizedBox(height: 14),
            SolarField(
              label: 'Email',
              controller: _email,
              hint: 'you@example.com',
              keyboardType: TextInputType.emailAddress,
              autofillHints: const <String>[AutofillHints.email],
            ),
            const SizedBox(height: 14),
            SolarField(
              label: 'Team number',
              controller: _team,
              hint: '98601B',
              textCapitalization: TextCapitalization.characters,
            ),
            const SizedBox(height: 14),
            SolarField(
              label: 'Password',
              controller: _password,
              hint: 'At least 8 characters',
              obscure: true,
              autofillHints: const <String>[AutofillHints.newPassword],
            ),
            const SizedBox(height: 14),
            SolarField(
              label: 'Confirm password',
              controller: _confirm,
              obscure: true,
              onSubmitted: (_) => _signUp(),
            ),
            const SizedBox(height: 24),
            SolarPillButton(
              label: 'Create account',
              loading: _loading,
              onTap: _signUp,
            ),
            const SizedBox(height: 12),
            Text(
              'By continuing you agree to the Terms and Privacy Policy.',
              textAlign: TextAlign.center,
              style: TextStyle(color: ink.muted, fontSize: 12, height: 1.5),
            ),
            const SizedBox(height: 18),
            Center(
              child: Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Text(
                    'Have an account?',
                    style: TextStyle(color: ink.muted, fontSize: 14),
                  ),
                  TextButton(
                    onPressed: solarHaptic(
                      () => Navigator.of(
                        context,
                      ).pushReplacementNamed(SignInScreen.routeName),
                    ),
                    style: TextButton.styleFrom(foregroundColor: ink.ink),
                    child: const Text('Sign in'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
