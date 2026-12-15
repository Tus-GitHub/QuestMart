import { validateListingInput } from './listing-validation.mjs';
export function sellerErrors(form) {
  const selected = Boolean(form.gameToken || (form.existingGameTitle && form.existingGameTitle === form.title));
  const validation = validateListingInput({ ...form, pricePaise: Math.round(Number(form.price) * 100), photos: [form.cover, ...form.photos] });
  const errors = validation.success ? {} : { ...validation.errors };
  if (!selected) errors.title = 'Select a game from Search library. Typing a name alone does not select it.';
  if (!/^\d+(\.\d{1,2})?$/.test(form.price) || errors.pricePaise) errors.pricePaise = 'Enter a price between ₹1 and ₹100,000, with no more than two decimal places.';
  if (!selected) delete errors.photos;
  else if (!form.cover) errors.photos = 'Select the game again to load its library cover. Uploading photos is optional.';
  else if (errors.photos) errors.photos = 'Use up to four valid uploaded photos. Photos are optional.';
  return Object.values(errors);
}
