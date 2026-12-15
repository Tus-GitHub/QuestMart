import { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { test, expect, vi } from 'vitest';
import ListingGamePicker from '../app/components/ListingGamePicker';
import { api } from '../lib/client-api.mjs';
vi.mock('../lib/client-api.mjs', () => ({ api: vi.fn() }));
test('the first input accepts search text, selects a game, and allows another search', async () => {
 globalThis.IS_REACT_ACT_ENVIRONMENT = true;
 vi.useFakeTimers();
 api.mockResolvedValue({results:[{id:1,name:'Elden Ring',token:'signed',cover:'https://example.com/cover.jpg'}]});
 const host=document.createElement('div'); document.body.appendChild(host);
 const root=createRoot(host);
 function Harness(){const [form,setForm]=useState({title:'',gameToken:null,existingGameTitle:null}); const ref=useRef(null); return <ListingGamePicker form={form} setForm={setForm} titleInput={ref}/>;}
 async function type(value){await act(async()=>{const input=host.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
 try {
  await act(async()=>root.render(<Harness/>));
  expect(host.querySelectorAll('input')).toHaveLength(1);
  expect(host.querySelector('input').readOnly).toBe(false);
  await type('Elden');
  expect(host.querySelector('input').value).toBe('Elden');
  await act(async()=>vi.advanceTimersByTimeAsync(350));
  expect(api).toHaveBeenCalledWith('/api/listing-games?search=Elden',expect.anything());
  await act(async()=>host.querySelector('[role="option"]').click());
  expect(host.querySelector('[aria-label="Selected game title"]').textContent).toContain('Elden Ring');
  await type('Halo');
  expect(host.querySelector('input').value).toBe('Halo');
  expect(host.querySelector('[aria-label="Selected game title"]')).toBeNull();
  await act(async()=>vi.advanceTimersByTimeAsync(350));
  expect(api).toHaveBeenLastCalledWith('/api/listing-games?search=Halo',expect.anything());
 } finally {await act(async()=>root.unmount()); host.remove();vi.useRealTimers();}
});
