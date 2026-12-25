/** form.requestSubmit() runs validation + onSubmit; iOS Safari < 16 lacks it, so fall back to a
 *  submit event (the handler does its own checks, so nothing is skipped). */
export function submitForm(form: HTMLFormElement | null) {
  if (!form) return;
  if (typeof form.requestSubmit === "function") form.requestSubmit();
  else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
}
