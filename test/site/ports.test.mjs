import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = {console};
page.globalThis = page;
vm.createContext(page);
vm.runInContext(readFileSync(new URL('../../site/ports.js', import.meta.url), 'utf8'), page);
const P = page.solarPorts, plain = (value) => JSON.parse(JSON.stringify(value));

test('only ports that exist hold something that fits them', () => {
  assert.deepEqual(plain(P.clean({p1: {kind: 'motor', name: 'Intake', gear: 'purple', back: 1}, p22: {kind: 'motor'}, wA: {kind: 'motor'}, wB: {kind: 'piston', name: 'Wing', back: true}}, 'vex')),
    {p1: {kind: 'motor', name: 'Intake', gear: 'green', back: true}, wB: {kind: 'piston', name: 'Wing'}});
});
test('motors and power', () => {
  const map = P.clean({...P.START.vex, p5: {kind: 'half', name: 'Lift'}, wA: {kind: 'piston', name: 'Wing'}}, 'vex');
  assert.deepEqual(plain(P.totals(map, 'vex')), {motors: 7, watts: 71.5, servos: 0, pistons: 1, free: 21, smart: 14});
});
test('code for PROS and VEXcode, motors of one name together', () => {
  const map = P.clean({...P.START.vex, p5: {kind: 'half', name: 'Lift'}, p12: {kind: 'inertial', name: ''}, p20: {kind: 'radio', name: ''}, wA: {kind: 'piston', name: 'Lift'}}, 'vex');
  assert.equal(P.pros(map), ['pros::MotorGroup left_drive({-1, -2, 3}, pros::MotorGearset::blue);', 'pros::Motor lift(5, pros::MotorGearset::green);', 'pros::MotorGroup right_drive({8, 9, -10}, pros::MotorGearset::blue);', 'pros::Imu inertial_1(12);', "pros::adi::Pneumatics lift_2('A', false);"].join('\n'));
  const lines = P.vexcode(map).split('\n');
  assert.equal(lines[0], 'motor LeftDrivePort1 = motor(PORT1, ratio6_1, true);');
  assert.equal(lines[3], 'motor_group LeftDrive = motor_group(LeftDrivePort1, LeftDrivePort2, LeftDrivePort3);');
  assert.ok(lines.includes('digital_out Lift2 = digital_out(Brain.ThreeWirePort.A);'));
});
test('FTC names and directions', () => {
  const map = P.clean({cm0: {kind: 'dc', name: 'Left front', back: true}, es5: {kind: 'servo', name: 'Claw'}}, 'ftc');
  assert.equal(P.java(map), 'DcMotorEx leftFront = hardwareMap.get(DcMotorEx.class, "leftFront");\nleftFront.setDirection(DcMotorSimple.Direction.REVERSE);\nServo claw = hardwareMap.get(Servo.class, "claw");');
  assert.equal(P.totals(map, 'ftc').servos, 1);
});
