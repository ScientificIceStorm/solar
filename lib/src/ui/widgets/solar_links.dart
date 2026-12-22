import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../theme/solar_ink.dart';
import 'solar_kit.dart';

final Uri solarPrivacyUrl = Uri.https('skyloft.tech', '/privacy');
final Uri solarTermsUrl = Uri.https('skyloft.tech', '/terms');

/// The contact section of the policy, with our email address.
final Uri solarContactUrl = Uri.parse('https://skyloft.tech/privacy#contact');

/// Opens a page of ours in a browser sheet over the app.
Future<void> openSolarLink(BuildContext context, Uri url) async {
  var opened = false;
  try {
    opened = await launchUrl(url, mode: LaunchMode.inAppBrowserView);
  } catch (_) {
    // Reported below.
  }
  if (!opened && context.mounted) {
    solarToast(context, "Couldn't open ${url.host}${url.path}.");
  }
}

/// A short line of text ending in links to the Terms and the Privacy policy.
class SolarLegalText extends StatefulWidget {
  const SolarLegalText({required this.lead, this.tail = '', super.key});

  final String lead;
  final String tail;

  @override
  State<SolarLegalText> createState() => _SolarLegalTextState();
}

class _SolarLegalTextState extends State<SolarLegalText> {
  late final TapGestureRecognizer _terms = TapGestureRecognizer()
    ..onTap = () => openSolarLink(context, solarTermsUrl);
  late final TapGestureRecognizer _privacy = TapGestureRecognizer()
    ..onTap = () => openSolarLink(context, solarPrivacyUrl);

  @override
  void dispose() {
    _terms.dispose();
    _privacy.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ink = SolarInk.of(context);
    final link = TextStyle(
      color: ink.sub,
      decoration: TextDecoration.underline,
      decorationColor: ink.muted,
    );
    return Text.rich(
      TextSpan(
        text: widget.lead,
        children: <InlineSpan>[
          TextSpan(text: 'Terms', style: link, recognizer: _terms),
          const TextSpan(text: ' and '),
          TextSpan(text: 'Privacy policy', style: link, recognizer: _privacy),
          TextSpan(text: widget.tail),
        ],
      ),
      textAlign: TextAlign.center,
      style: TextStyle(color: ink.muted, fontSize: 12, height: 1.5),
    );
  }
}
