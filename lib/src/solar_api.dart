import 'package:http/http.dart' as http;

import 'config/solar_config.dart';
import 'core/json_api_client.dart';
import 'services/robo_server_client.dart';
import 'services/robot_events_client.dart';
import 'services/solar_server_client.dart';
import 'services/world_skills_client.dart';

class SolarApi {
  SolarApi._({
    required this.config,
    required http.Client httpClient,
    required this.server,
  }) : _jsonClient = JsonApiClient(httpClient);

  factory SolarApi({
    required SolarConfig config,
    http.Client? httpClient,
    SolarServerClient? server,
  }) {
    return SolarApi._(
      config: config,
      httpClient: httpClient ?? http.Client(),
      server: server,
    );
  }

  static Future<SolarApi> fromLocalConfig({
    String configFilePath = 'solar.local.json',
    http.Client? httpClient,
  }) async {
    final config = await SolarConfig.load(configFilePath: configFilePath);
    return SolarApi(config: config, httpClient: httpClient);
  }

  final SolarConfig config;

  /// skyloft.tech, for when RobotEvents can't answer.
  final SolarServerClient? server;
  final JsonApiClient _jsonClient;

  bool get isRateLimited => _jsonClient.isRateLimited;

  late final RobotEventsClient robotEvents = RobotEventsClient(
    jsonClient: _jsonClient,
    apiKey: config.robotEventsApiKey,
    baseUrl: config.robotEventsBaseUrl,
    server: server,
  );

  late final WorldSkillsClient worldSkills = WorldSkillsClient(
    jsonClient: _jsonClient,
    baseUrl: config.worldSkillsBaseUrl,
  );

  late final RoboServerClient roboServer = RoboServerClient(
    jsonClient: _jsonClient,
    baseUrl: config.roboServerBaseUrl,
  );

  void close() {
    _jsonClient.close();
    server?.close();
  }
}
