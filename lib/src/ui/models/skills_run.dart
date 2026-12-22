enum SkillsRunKind {
  driver('Driver'),
  auton('Auton');

  const SkillsRunKind(this.label);

  final String label;
}

/// A skills score you saved after a practice run.
class SkillsRun {
  const SkillsRun({
    required this.id,
    required this.kind,
    required this.score,
    required this.teamNumber,
    required this.at,
  });

  factory SkillsRun.fromJson(Map<String, dynamic> json) => SkillsRun(
    id: json['id'] as String,
    kind: json['kind'] == SkillsRunKind.auton.name
        ? SkillsRunKind.auton
        : SkillsRunKind.driver,
    score: (json['score'] as num).toInt(),
    teamNumber: json['team'] as String? ?? '',
    at: DateTime.fromMillisecondsSinceEpoch((json['at'] as num).toInt()),
  );

  final String id;
  final SkillsRunKind kind;
  final int score;
  final String teamNumber;
  final DateTime at;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'kind': kind.name,
    'score': score,
    'team': teamNumber,
    'at': at.millisecondsSinceEpoch,
  };
}
