import '../models/app_account.dart';
import '../models/skills_run.dart';
import 'account_repository.dart';

class InMemoryAccountRepository implements AccountRepository {
  AppSettings _settings = AppSettings.empty;
  final Map<String, AppAccount> _accounts = <String, AppAccount>{};

  @override
  Future<void> close() async {}

  final Map<String, SkillsRun> _skillsRuns = <String, SkillsRun>{};

  @override
  Future<List<SkillsRun>> loadSkillsRuns() async =>
      _skillsRuns.values.toList()..sort((a, b) => b.at.compareTo(a.at));

  @override
  Future<void> saveSkillsRun(SkillsRun run) async => _skillsRuns[run.id] = run;

  @override
  Future<void> deleteSkillsRun(String id) async => _skillsRuns.remove(id);

  @override
  Future<void> eraseAll() async {
    _skillsRuns.clear();
    _settings = AppSettings.empty;
    _accounts.clear();
  }

  @override
  Future<AppAccount?> findByEmail(String email) async {
    return _accounts[email.trim().toLowerCase()];
  }

  @override
  Future<AppSettings> loadSettings() async {
    return _settings;
  }

  @override
  Future<void> saveAccount(AppAccount account) async {
    _accounts[account.normalizedEmail] = account;
  }

  @override
  Future<void> saveSettings(AppSettings settings) async {
    _settings = settings;
  }
}
