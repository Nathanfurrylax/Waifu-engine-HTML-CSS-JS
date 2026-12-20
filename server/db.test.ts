import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from './db.ts';
import { DEFAULT_WEIGHTS } from './engine.ts';

test('SQLite isolates user data by discord:<id> and cascades GDPR deletion', () => {
  const db = createDatabase(':memory:');
  try {
    const u1 = db.upsertUser({ discordId: '111', username: 'alice', globalName: 'Alice', avatarHash: null });
    const u2 = db.upsertUser({ discordId: '222', username: 'bob', globalName: 'Bob', avatarHash: null });

    db.cacheCharacters([
      {
        charKey: 'anilist:42',
        source: 'anilist',
        externalId: '42',
        name: 'Frieren',
        nativeName: 'フリーレン',
        series: 'Sousou no Frieren',
        imageUrl: 'https://s4.anilist.co/file/anilistcdn/character/large/b42.png',
        description: 'Calm elf mage.',
        gender: 'Female',
        age: null,
        category: 'anime',
        favoritesCount: 10000,
        traits: { personality: ['Calme'], appearance: [], archetype: ['Magicienne'], behavior: [], universe: ['Fantasy'], role: [] },
        apiTags: ['Fantasy', 'Adventure', 'Magic'],
        rawUrl: 'https://anilist.co/character/42',
        updatedAt: new Date().toISOString(),
      },
    ]);

    db.setFavorite(u1.userId, 'anilist:42', true);
    db.setRating(u1.userId, 'anilist:42', 9);
    db.setFeedback(u1.userId, 'anilist:42', 'like');
    db.savePreferences(u1.userId, { ...DEFAULT_WEIGHTS, personality: 90, minThreshold: 40 });
    db.saveAppearance(u1.userId, { theme: 'cyberpunk', density: 'compact', animations: false });
    db.recordSession(u1.userId, 'diversified', 12, 78.4, ['Test session']);
    db.addReport(u1.userId, 'anilist:42', 'Erreur de description', 'Test');

    assert.equal(db.getUserStats(u1.userId).favorites, 1);
    assert.equal(db.getUserStats(u1.userId).ratings, 1);
    assert.equal(db.getUserStats(u2.userId).favorites, 0);
    assert.equal(db.getPreferences(u1.userId).personality, 90);
    assert.equal(db.getAppearance(u1.userId).theme, 'cyberpunk');
    assert.equal(db.listSessions(u1.userId).length, 1);

    // GDPR delete u1 must NOT affect u2 or shared character cache
    db.deleteUserAllData(u1.userId);
    assert.equal(db.getUser(u1.userId), null);
    assert.equal(db.getUserStats(u1.userId).favorites, 0);
    assert.equal(db.listSessions(u1.userId).length, 0);
    assert.ok(db.getUser(u2.userId));
    assert.ok(db.getCharacter('anilist:42'));
  } finally {
    db.raw.close();
  }
});
