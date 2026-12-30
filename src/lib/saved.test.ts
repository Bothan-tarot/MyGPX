import { describe, expect, it } from 'vitest';
import { addWaypoint, createDocument, renameDocument } from './gpx/edit';
import { isDirty } from './saved';
import { parseSession, toStoredFiles } from './session';

describe('modifications non enregistrées', () => {
  const doc = addWaypoint(createDocument('A'), [6, 45]);
  const saved = { content: doc };

  it('suit le contenu, pas la couleur ni la visibilité', () => {
    expect(isDirty(doc, saved)).toBe(false);
    expect(isDirty({ ...doc, color: '#000000', visible: false }, saved)).toBe(false);
    expect(isDirty(renameDocument(doc, 'B'), saved)).toBe(true);
    expect(isDirty(addWaypoint(doc, [7, 45]), saved)).toBe(true);
  });

  it('une trace jamais enregistrée compte dès qu\'elle a un contenu', () => {
    expect(isDirty(createDocument('vide'), undefined)).toBe(false);
    expect(isDirty(doc, undefined)).toBe(true);
  });

  it('survit à un rechargement', () => {
    const other = renameDocument(doc, 'B');
    const reload = (d: typeof doc) => {
      const files = toStoredFiles([d], { [doc.id]: { ...saved, target: { kind: 'path', name: 'a.gpx', path: 'C:/a.gpx' } } });
      const s = parseSession(structuredClone({ docs: [d], selectedId: null, files }))!;
      return { dirty: isDirty(s.docs[0], s.files[doc.id]), target: s.files[doc.id].target?.name };
    };
    expect(reload(doc)).toEqual({ dirty: false, target: 'a.gpx' });
    expect(reload(other)).toEqual({ dirty: true, target: 'a.gpx' });
  });

  it('ignore des liens de fichiers mal formés', () => {
    const files = { [doc.id]: { target: { kind: 'path' }, dirty: false }, autre: { dirty: true } };
    expect(parseSession({ docs: [doc], files })?.files).toEqual({ [doc.id]: { target: undefined, content: doc } });
  });
});
