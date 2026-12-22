import '../models/app_account.dart';
import '../models/skills_run.dart';

abstract class AccountRepository {
  Future<AppSettings> loadSettings();

  Future<void> saveSettings(AppSettings settings);

  Future<AppAccount?> findByEmail(String email);

  Future<void> saveAccount(AppAccount account);

  /// Saved skills scores, newest first.
  Future<List<SkillsRun>> loadSkillsRuns();

  Future<void> saveSkillsRun(SkillsRun run);

  Future<void> deleteSkillsRun(String id);

  /// Removes every account, setting and saved score from this device.
  Future<void> eraseAll();

  Future<void> close();
}
