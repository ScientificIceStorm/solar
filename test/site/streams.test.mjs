import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BEHIND, startClock, videoClocks, belongs, readFeed, readLink, titleFit, wrongVideo, youtubeApi, nearEvents, holds, clipMatch, strayStream, otherState} from '../../scripts/find-streams.mjs';

const event = (name, start, end = start) => ({name, start: start + 'T14:00:00Z', end: end + 'T23:00:00Z'});
const video = (title, published) => ({title, published: published + 'T18:00:00Z'});

test('reads every kind of link events post', () => {
  assert.deepEqual(readLink('https://youtube.com/live/_ocdVAisggw?feature=share'), {video: '_ocdVAisggw'});
  assert.deepEqual(readLink('youtu.be/6S-7L5Uvl98'), {video: '6S-7L5Uvl98'});
  assert.deepEqual(readLink('https://www.youtube.com/@roboticsisez/streams'), {page: '/@roboticsisez'});
  assert.deepEqual(readLink('https://www.youtube.com/channel/UC-grQ9qvMoKXjtxOPDrC-yg/videos'), {channel: 'UC-grQ9qvMoKXjtxOPDrC-yg'});
  assert.deepEqual(readLink('https://vimeo.com/123456789'), {vimeo: '123456789', hash: undefined});
  assert.deepEqual(readLink('https://www.twitch.tv/WPI_vex_robotics'), {twitch: 'wpi_vex_robotics'});
  assert.equal(readLink('https://www.twitch.tv/videos/123'), null);
  assert.equal(readLink('not a link at all'), null);
});

test('a video belongs to the event its title names, at that time', () => {
  const berkeley = event('Harbor Havoc Signature Event: VEX V5 Robotics Competition - Override', '2026-10-16', '2026-10-17');
  assert.ok(belongs(video('Harbor Havoc Drivers Signature Event Day 1 2026-2027 Season', '2026-10-16'), berkeley));
  assert.ok(!belongs(video('Harbor Havoc Drivers Signature Event Day 1 2026-2027 Season', '2026-12-20'), berkeley));
  assert.ok(!belongs(video('VEX V5 Override Tournament', '2026-10-16'), berkeley));
  assert.ok(belongs(video('VEX V5 Override Tournament', '2026-10-16'), berkeley, true));
  assert.ok(!belongs(video('Varsity Football vs Central', '2026-10-16'), berkeley, true));
});

test('middle and high school events on one day are kept apart', () => {
  const middle = event('North Union Middle School Qualifier: VEX V5 Robotics', '2026-10-31');
  assert.ok(!belongs(video('2026 North Union High School Qualifier: VEX V5', '2026-10-31'), middle));
});

test('last season and other programs are left out', () => {
  assert.ok(wrongVideo('Cal Poly Gear Slingers Open 2025', 'Central Coast VEX', '2027-02-13'));
  assert.ok(wrongVideo('Slugger Signature Event Middle School Division', 'Slugger Signature Event (High School)', '2026-12-06'));
  assert.ok(wrongVideo('Ignite Push Back Playoffs', 'Ignite Overload', '2027-02-13'));
  assert.ok(wrongVideo('REACT IQ Scrimmage Level Up', 'V5 Scrimmage', '2026-11-29'));
  assert.ok(wrongVideo('San Diego 12th Annual VEX', '2026 San Diego VEX Ninth Annual', '2026-10-17'));
  assert.ok(!wrongVideo('Override @ McCallum V5RC 12/05/26', 'Override @ McCallum', '2026-12-05'));
  assert.ok(!wrongVideo('Championship 2026-2027', 'Championship', '2027-02-05'));
});

test('one shared word is not a match', () => {
  assert.equal(titleFit('Sunshine Showdown', 'Sunshine Coast Classic'), 0);
  assert.equal(titleFit('SoCal - H - Scrimmage 2 - Q1', 'VEX V5 Robotics Competition Scrimmage'), 0);
  assert.equal(wrongVideo('BIOBUZZ Central Ohio League Meet 1', 'Central Ohio HIGH SCHOOL League', '2026-11-12'), true);
  assert.equal(titleFit('Lobstah Bowl', 'The Lobstah Bowl VEX V5 Robotics Competition'), 1);
});

test('reads a channel feed', () => {
  assert.deepEqual(readFeed('<feed><entry><yt:videoId>_ocdVAisggw</yt:videoId><title>A &amp; B</title><published>2026-12-06T01:06:34+00:00</published></entry></feed>'),
    [{id: '_ocdVAisggw', title: 'A & B', published: '2026-12-06T01:06:34+00:00'}]);
});

test('looks channels up through the official API when there is a key', async () => {
  const calls = [], id = 'UC-grQ9qvMoKXjtxOPDrC-yg';
  const youtube = youtubeApi('k', async (url) => { calls.push(new URL(url)); return {ok: true, json: async () => url.includes('/channels') ? {items: [{id}]} : {items: [{snippet: {title: 'Day 1', resourceId: {videoId: '_ocdVAisggw'}}, contentDetails: {videoPublishedAt: '2026-12-06T01:06:34Z'}}, {snippet: {}}]}}; });
  assert.equal(await youtube.channel('/@roboticsisez'), id);
  assert.equal(calls[0].searchParams.get('forHandle'), '@roboticsisez');
  assert.deepEqual(await youtube.videos(id), [{id: '_ocdVAisggw', title: 'Day 1', published: '2026-12-06T01:06:34Z'}]);
  assert.equal(calls[1].searchParams.get('playlistId'), 'UU-grQ9qvMoKXjtxOPDrC-yg');
});

test('one clock per video places its matches', () => {
  const at = (minute) => new Date(Date.UTC(2026, 11, 5, 17, minute)).toISOString(), began = (minute) => Date.UTC(2026, 11, 5, 17, minute) / 1000;
  const matches = [1, 2, 3, 4].map((id) => ({id, started: at(id * 5), division: {id: 1}}));
  // The overlay reader starts 5 seconds before autonomous; this video began at 17:00 and runs on time.
  const read = videoClocks(matches, {1: {video: 'aaaaaaaaaaa', t: 295}, 2: {video: 'aaaaaaaaaaa', t: 595}, 3: {video: 'aaaaaaaaaaa', t: 895}});
  assert.deepEqual(read.aaaaaaaaaaa, {clock: [began(0), began(5), began(15)], divs: [1], placed: 3, read: true});
  // The server's links start 35 seconds early and leave out how far a stream runs behind.
  const link = (t) => 'https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?start=' + t + '&autoplay=1';
  assert.equal(videoClocks(matches, {}, {1: link(265), 2: link(565), 3: link(865)}).bbbbbbbbbbb.clock[0], began(0) - BEHIND);
  assert.deepEqual(videoClocks(matches, {}, {1: link(265)}), {});
});

test('a stream with an official start places matches, and a division stream only its own', () => {
  const matches = [[1, 1, '17:10'], [2, 2, '17:20'], [3, 1, '23:00']].map(([id, division, time]) => ({id, started: '2026-12-05T' + time + ':00Z', division: {id: division}}));
  const video = {start: '2026-12-05T17:00:00Z', end: '2026-12-05T22:00:00Z', title: 'Big Event Science Division'}, divisions = [{id: 1, name: 'Science'}, {id: 2, name: 'Technology'}];
  assert.deepEqual([startClock(video, matches).placed, startClock(video, matches, divisions).placed], [2, 1]);
  assert.deepEqual(startClock(video, matches, divisions).divs, [1]);
  assert.equal(startClock({...video, title: 'Big Event'}, matches, divisions), null);
  assert.equal(startClock({title: 'An upload'}, matches), null);
});

test('a stream is tied to an event by rare words, when it ran and the official times', () => {
  const day = (hour, date = 14) => new Date(Date.UTC(2026, 10, date, hour)).toISOString(), event = (sku, name, city, date = 14) => ({sku, name, start: day(5, date), end: day(5, date), location: {city, venue: ''}});
  const events = [event('A', 'Grandville Holiday Tournament: High School', 'Grandville'), event('B', 'Grandville Holiday Tournament: Middle School', 'Grandville'), event('C', 'Loveland Open', 'Loveland'), event('D', 'Loveland Late', 'Loveland', 28)];
  const near = (title, by = '') => nearEvents({title, by, start: day(14)}, events).map(({event: {sku}}) => sku);
  assert.deepEqual(near('11/14 High School Morning Rounds - Grandville'), ['A']);
  assert.deepEqual(near('VEX tournament', 'Loveland Tigers'), ['C']);
  assert.deepEqual(near('VEX Holiday Tournament morning'), []);
  assert.deepEqual(near('VEX IQ Loveland'), []);
  // One word of the name is not enough, unless the channel already films in that region, and then only there.
  const spread = [{...event('E', 'Quokka Marsupial League', 'Decatur'), location: {city: 'Decatur', region: 'Georgia'}}], from = (homes) => nearEvents({title: 'Quokka finals', by: 'Dawgs', start: day(14)}, spread, new Map(homes)).length;
  assert.deepEqual([from([]), from([['Dawgs', new Set(['Georgia'])]]), from([['Dawgs', new Set(['Michigan'])]])], [0, 1, 0]);
  const matches = Array.from({length: 10}, (_, index) => ({started: new Date(Date.UTC(2026, 10, 14, 15, index * 6)).toISOString()}));
  assert.equal(holds({start: day(14), end: day(17)}, matches), true);
  assert.equal(holds({start: day(11), end: day(17)}, matches), false);
  assert.equal(holds({start: day(14), end: day(22)}, matches), false);
  assert.equal(holds({start: day(14), end: day(17)}, matches.slice(0, 5)), false);
});
test('a short upload is one match when its title says so', () => {
  const matches = [{id: 1, round: 'qualification', instance: 1, matchNumber: 17}, {id: 2, round: 'finals', instance: 1, matchNumber: 2}, {id: 3, round: 'semifinals', instance: 1, matchNumber: 2}, {id: 4, round: 'qualification', instance: 1, matchNumber: 2}, {id: 5, round: 'round16', instance: 2, matchNumber: 1}];
  const clip = (title, more = {}) => clipMatch({title, length: 180, ...more}, matches)?.id ?? null;
  assert.deepEqual(['Open 2026 - Q17', 'Signature Event - VEX V5 Finals 2', 'SF 1-2', 'Semi-finals 1-2', 'Qualification Match #2', 'Open 2026 - R16 2-1', 'Open 2026 - F1-2'].map((title) => clip(title)), [1, 2, 3, 3, 4, 5, 2]);
  assert.deepEqual([clip('Q17 and Q2'), clip('Q99'), clip('Finals 2026'), clip('Q17', {length: 9000}), clip('Q17', {start: '2026-11-14T14:00:00Z'})], [null, null, null, null, null]);
});
test('streams of other days and false starts are left out', () => {
  const event = {start: '2026-11-08T05:00:00Z', end: '2026-11-08T05:00:00Z'}, ran = (start, end) => strayStream({start, end}, event);
  assert.equal(ran('2026-11-08T15:02:59Z', '2026-11-08T20:39:55Z'), false);
  assert.equal(ran('2026-11-08T14:38:00Z', '2026-11-08T14:40:15Z'), true);
  assert.equal(ran('2025-09-13T14:02:22Z', '2025-09-13T22:20:14Z'), true);
  assert.equal(ran('2026-11-08T15:02:59Z', undefined), false, 'still running');
  assert.equal(strayStream({}, event), false, 'a plain upload has no start');
  assert.equal(strayStream({start: '2026-11-08T14:38:00Z', end: '2026-11-08T14:40:15Z'}, event, 1), false, 'it shows a match');
});
test('a channel named after another state needs matches to show for it', () => {
  const ohio = {location: {region: 'Ohio'}}, video = {from: 'channel', by: 'Oregon Robotics'};
  assert.equal(otherState(video, ohio), true);
  assert.equal(otherState({...video, placed: 12}, ohio), false);
  assert.equal(otherState({...video, linked: true}, ohio), false);
  assert.equal(otherState(video, {location: {region: 'Oregon'}}), false);
  assert.equal(otherState({...video, by: 'The Bionic Tigers'}, ohio), false);
});
