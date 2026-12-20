"""Tests for scout.py's title filter. Run: python -m pytest tools/stream_marks -q"""

from scout import looks_like_event


def test_competition_streams_are_checked():
    for title in [
        "LAUNCH Signature Event : Day 2",
        "PAS-VEX V5RC Signature Event Day 3 — 26-27 Override: Livestream",
        "5.1 VEX Battle: Los Angeles OVERRIDE 2026-12-20 08:46",
        "CA Boces VEX Tournament 2026",
        "Stauffer VEX V5 Robotics Challenge Tournament - October 3, 2026",
        "Midcoast Maineiacs Turkey Bowl 2026: Final Four | Elite VEX Override Qualifier",
        "VEX the Halls - Robotics Competition 12/18/2026",
    ]:
        assert looks_like_event(title), title


def test_other_videos_that_say_vex_are_not():
    for title in [
        "Robot Pacman vs Lava Monster vs Ms Pacman vs Scary Pacman is a Rehearsal to go to Cartoon Cat",
        "FERAL · Vex live · 20 Dec",
        "Parallel Rebirth I 【TlaiGa Vex】 EP.17",
        "CUSTOM LEGO NINJAGO I NOKT, DRIX, GENERAL VEX AND THE BONE WARRIOR SQUAD I UNOFFICIAL MINIFIGURES",
        "RVX VEX Is live ⛄⛄",
        "Deep Melodic Techno 2 Hours Mix 2026 🎧 🔥 I Progressive Underground Live",
        "VEX Override Tier List: Top High School Teams (Signatures)",
        "Pure pursuit in VEX: the lookahead circle explained #shorts",
    ]:
        assert not looks_like_event(title), title
