import { describe, expect, it } from 'vitest';
import { parseSession } from './session';
import { createDocument } from './gpx/edit';

describe('relecture de session', () => {
  it('garde les documents valides, y compris les points de contrôle', () => {
    const doc = createDocument('A');
    doc.tracks = [{ id: 't', segments: [[{ lat: 1, lon: 2, ctrl: 'running' }]] }];
    const s = parseSession({ docs: [doc], selectedId: doc.id });
    expect(s?.docs).toEqual([doc]);
    expect(s?.selectedId).toBe(doc.id);
  });

  it('ignore les documents mal formés et une sélection orpheline', () => {
    const doc = createDocument('A');
    const s = parseSession({ docs: [doc, { id: 3 }, null, 'x'], selectedId: 'disparu' });
    expect(s?.docs).toHaveLength(1);
    expect(s?.selectedId).toBeNull();
  });

  it('rejette une session illisible', () => {
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession({ docs: 'nope' })).toBeNull();
  });

  it('rend visible un document sans indication de visibilité', () => {
    const { visible: _v, ...doc } = createDocument('A');
    expect(parseSession({ docs: [doc] })?.docs[0].visible).toBe(true);
  });
});
