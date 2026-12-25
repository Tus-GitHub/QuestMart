"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client-api.mjs";
import { listingCover } from "@/lib/listing-cover.mjs";
import { sellerErrors } from "@/lib/seller-validation.mjs";
import { useUI } from "./UIProvider";

const empty = {
  title: "",
  cover: null,
  gameToken: null,
  existingGameTitle: null,
  platform: "PS5",
  format: "disc",
  condition: "good",
  price: "",
  description: "",
  photos: [],
};

/**
 * Everything behind the listing form, shared by the seller studio (/sell) and the sell screen in the
 * walk-in world. `editor` goes straight to SellerEditor. `onSaved` runs after a listing was saved.
 */
export default function useListingForm(onSaved) {
  const { notify, motionDisabled } = useUI();
  const [form, setForm] = useState(empty),
    [editing, setEditing] = useState(null),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState("");
  const titleInput = useRef(null);
  function change(e) {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  }
  function resetEditor() {
    setForm(empty);
    setEditing(null);
    setError("");
  }
  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setError("");
    if (file.size > 3000000) {
      setError("Keep each photo under 3 MB.");
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.set("photo", file);
      const data = await api("/api/uploads", { method: "POST", body });
      setForm((f) => ({ ...f, photos: [...f.photos, data.url].slice(0, 4) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }
  function showPublishError(message) {
    setError(message);
    requestAnimationFrame(() => {
      const summary = document.getElementById('listing-publish-errors');
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView({ behavior: motionDisabled ? 'instant' : 'smooth', block: 'center' });
    });
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || uploading) return;
    setError("");
    const errors = sellerErrors(form);
    if (errors.length) { showPublishError(errors.join('\n')); return; }
    setBusy(true);
    try {
      await api(editing ? "/api/listings/" + editing : "/api/listings", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({
          ...form,
          pricePaise: Math.round(Number(form.price) * 100),
        }),
      });
      notify(editing ? "Listing updated." : "Your game is on the marketplace.");
      const wasEditing = Boolean(editing);
      resetEditor();
      await onSaved?.(wasEditing);
    } catch (err) {
      showPublishError(err.message);
    } finally {
      setBusy(false);
    }
  }
  function edit(item) {
    setEditing(item.id);
    setForm({
      ...item,
      gameToken: null,
      existingGameTitle: item.steam_app_id ? item.title : null,
      cover: listingCover(item.steam_app_id),
      price: String(item.price_paise / 100),
      photos: item.photos.filter(url => url !== listingCover(item.steam_app_id)),
    });
    setError("");
  }
  return {
    editor: { form, setForm, editing, busy, uploading, error, titleInput, change, upload, submit, resetEditor },
    edit,
    setBusy,
  };
}
