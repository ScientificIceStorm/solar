import 'package:flutter/material.dart';

import '../../app/solar_app_scope.dart';
import '../../core/api_exception.dart';
import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import 'home_screen.dart';
import 'reset_password_screen.dart';
import 'sign_up_screen.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});

  static const routeName = '/sign-in';

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final TextEditingController _email = TextEditingController();
  final TextEditingController _password = TextEditingController();
  bool _loading = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    setState(() => _loading = true);
    try {
      await SolarAppScope.of(
        context,
      ).signIn(email: _email.text, password: _password.text);
      if (!mounted) return;
      Navigator.of(
        context,
      ).pushNamedAndRemoveUntil(HomeScreen.routeName, (route) => false);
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
            const Align(
              alignment: Alignment.centerLeft,
              child: SolarBackHeader(),
            ),
            const SizedBox(height: 28),
            Text('Welcome back', style: solarTitleStyle(ink)),
            const SizedBox(height: 8),
            Text(
              'Sign in to see your team.',
              style: TextStyle(color: ink.muted, fontSize: 15),
            ),
            const SizedBox(height: 28),
            SolarField(
              label: 'Email',
              controller: _email,
              hint: 'you@example.com',
              keyboardType: TextInputType.emailAddress,
              autofillHints: const <String>[AutofillHints.email],
            ),
            const SizedBox(height: 16),
            SolarField(
              label: 'Password',
              controller: _password,
              hint: 'Your password',
              obscure: true,
              autofillHints: const <String>[AutofillHints.password],
              onSubmitted: (_) => _signIn(),
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: solarHaptic(
                  () => Navigator.of(
                    context,
                  ).pushNamed(ResetPasswordScreen.routeName),
                ),
                style: TextButton.styleFrom(foregroundColor: ink.blue),
                child: const Text('Forgot password?'),
              ),
            ),
            const SizedBox(height: 12),
            SolarPillButton(
              key: const ValueKey<String>('sign-in'),
              label: 'Sign in',
              loading: _loading,
              onTap: _signIn,
            ),
            const SizedBox(height: 28),
            Center(
              child: Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Text(
                    'New here?',
                    style: TextStyle(color: ink.muted, fontSize: 14),
                  ),
                  TextButton(
                    onPressed: solarHaptic(
                      () => Navigator.of(
                        context,
                      ).pushReplacementNamed(SignUpScreen.routeName),
                    ),
                    style: TextButton.styleFrom(foregroundColor: ink.ink),
                    child: const Text('Create an account'),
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
