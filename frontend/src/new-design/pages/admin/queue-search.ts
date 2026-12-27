/** Local queue search only. Never put participant names or review text in the URL. */
export const queueSearch = (query:string,...fields:(string|null|undefined)[]) => {
  const normalize=(text:string)=>text.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const words=normalize(query.trim()).split(/\s+/).filter(Boolean);
  const source=normalize(fields.filter(Boolean).join(' '));
  return words.every(word=>source.includes(word));
};
