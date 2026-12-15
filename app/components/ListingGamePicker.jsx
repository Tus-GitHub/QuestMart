"use client";
import { useEffect, useId, useState } from 'react';
import { api } from '@/lib/client-api.mjs';
export default function ListingGamePicker({ form, setForm, titleInput }) {
  const id = useId();
  const [search,setSearch] = useState('');
  const [results,setResults] = useState([]);
  const [message,setMessage] = useState('');
  const [loading,setLoading] = useState(false);
  const [open,setOpen] = useState(false);
  const [active,setActive] = useState(-1);
  const [retry,setRetry] = useState(0);
  const selected = Boolean(form.gameToken || (form.existingGameTitle && form.existingGameTitle === form.title));
  useEffect(() => {
    setResults([]); setActive(-1); setMessage('');
    if (selected || search.trim().length < 2) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await api('/api/listing-games?search=' + encodeURIComponent(search), {signal:controller.signal});
        if (controller.signal.aborted) return;
        setResults(data.results);
        setMessage(data.fallback ? 'The full library is unavailable. Showing matching featured games only. Retry for more results.' : data.results.length ? 'Choose the matching game below.' : 'No matching game found. Try its official title. A library selection is required.');
      } catch(error) { if (!controller.signal.aborted) setMessage(error.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    },300);
    return () => { clearTimeout(timer); controller.abort(); };
  },[search,selected,retry]);
  function choose(game) {
    setForm(previous => ({...previous,title:game.name,gameToken:game.token,cover:game.cover,steamAppId:game.id,existingGameTitle:null}));
    setOpen(false);
  }
  return <div className="span-two listing-game-picker" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id}>Game title — search library</label>
    <input id={id} ref={titleInput} role="combobox" aria-autocomplete="list" aria-expanded={open && !selected} aria-controls={id+'-results'} aria-activedescendant={open && active >= 0 ? id+'-'+active : undefined} aria-describedby={id+'-hint'} autoComplete="off" value={search} minLength={2} maxLength={120} placeholder="Type a game name to search..."
      onFocus={() => setOpen(true)}
      onChange={event => { setSearch(event.target.value); setForm(previous => ({...previous,title:'',cover:null,gameToken:null,steamAppId:null,existingGameTitle:null})); setResults([]); setActive(-1); setOpen(true); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setOpen(false); return; }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive(value => Math.max(0,Math.min(results.length-1,value+(event.key === 'ArrowDown' ? 1 : -1)))); }
        if (event.key === 'Enter' && open && !selected) { event.preventDefault(); if (results[active]) choose(results[active]); }
      }} />
    {selected && <p className="small" aria-label="Selected game title"><strong>Selected game:</strong> {form.title}</p>}
    {open && !selected && <ul id={id+'-results'} role="listbox" aria-label="Matching library games" className="listing-game-results">
      {results.map((game,index) => <li key={game.id} id={id+'-'+index} role="option" aria-selected={active === index} onMouseDown={event => event.preventDefault()} onClick={() => choose(game)}>{game.name}</li>)}
    </ul>}
    <p id={id+'-hint'} className="small muted" role="status">{selected ? 'Library title selected. Your listing represents your own physical copy.' : loading ? 'Searching library...' : message || 'Type at least two characters, then select a game. Titles come from the Steam library; choose your copy’s platform separately.'}</p>
    {!selected && !loading && message && <button type="button" className="text-link" onClick={() => {setRetry(value => value+1);setOpen(true);}}>Retry search</button>}
  </div>;
}
