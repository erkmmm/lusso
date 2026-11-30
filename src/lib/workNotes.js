import {isProjectDocumentNote} from './projectDocumentLinks.js';

export const isTodo = note => !!note && !note.deletedAt && !isProjectDocumentNote(note) &&
  (note.kind === 'todo' || Boolean(note.dueDate));

export const isOpenTodo = note => isTodo(note) && !note.completedAt &&
  !['completed','cancelled'].includes(note.status);

export function splitWorkNotes(records,jobId) {
  const notes=[],open=[],done=[];
  for(const record of records){
    if (!record || record.deletedAt || (jobId && record.jobId && record.jobId!==jobId) || isProjectDocumentNote(record)) continue;
    if (!isTodo(record)) notes.push(record);
    else (isOpenTodo(record)?open:done).push(record);
  }
  return {notes,open,done};
}
