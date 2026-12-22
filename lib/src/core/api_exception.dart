class SolarApiException implements Exception {
  SolarApiException(
    this.message, {
    this.statusCode,
    this.uri,
    this.details,
    this.retryAfter,
  });

  final String message;
  final int? statusCode;
  final Uri? uri;
  final Object? details;
  final Duration? retryAfter;

  String get userMessage => switch (statusCode) {
    401 || 403 => "VEX Events isn't letting us in right now. Try again later.",
    429 =>
      'VEX Events is busy. Try again in ${retryAfter?.inSeconds ?? 30} seconds.',
    _ => "Can't reach VEX Events. Check your internet and try again.",
  };

  @override
  String toString() {
    final pieces = <String>[message];
    if (statusCode != null) {
      pieces.add('status=$statusCode');
    }
    if (uri != null) {
      pieces.add('uri=$uri');
    }
    if (details != null) {
      pieces.add('details=$details');
    }
    return 'SolarApiException(${pieces.join(', ')})';
  }
}
