import 'package:flutter/material.dart';

import '../theme/solar_ink.dart';
import '../widgets/solar_kit.dart';
import 'sign_in_screen.dart';

enum VerificationKind { signUp, resetPassword }

class VerificationDetails {
  const VerificationDetails({
    required this.kind,
    required this.title,
    required this.message,
    required this.email,
    required this.primaryActionLabel,
  });

  final VerificationKind kind;
  final String title;
  final String message;
  final String email;
  final String primaryActionLabel;

  factory VerificationDetails.signUp({required String email}) {
    return VerificationDetails(
      kind: VerificationKind.signUp,
      title: 'Check your email',
      message: 'We sent a link to $email. Open it, then come back and sign in.',
      email: email,
      primaryActionLabel: 'Back to sign in',
    );
  }

  factory VerificationDetails.resetPassword({required String email}) {
    return VerificationDetails(
      kind: VerificationKind.resetPassword,
      title: 'Check your email',
      message:
          'If there is an account for $email, a reset link is on its way. '
          'Open it on this phone to choose a new password.',
      email: email,
      primaryActionLabel: 'Back to sign in',
    );
  }
}

class VerificationScreen extends StatelessWidget {
  const VerificationScreen({required this.details, super.key});

  static const routeName = '/verification';

  final VerificationDetails details;

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    return SolarPage(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            const SolarBackHeader(),
            const SizedBox(height: 40),
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: ink.chip,
                  shape: BoxShape.circle,
                ),
                child: Icon(Icons.mail_outline_rounded, color: ink.ink),
              ),
            ),
            const SizedBox(height: 22),
            Text(details.title, style: solarTitleStyle(ink)),
            const SizedBox(height: 8),
            Text(
              details.message,
              style: TextStyle(color: ink.muted, fontSize: 15, height: 1.5),
            ),
            const SizedBox(height: 28),
            SolarPillButton(
              label: details.primaryActionLabel,
              onTap: () => Navigator.of(context).pushNamedAndRemoveUntil(
                SignInScreen.routeName,
                (route) => route.isFirst,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
