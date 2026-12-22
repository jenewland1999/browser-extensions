chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.tab ||
    !message ||
    typeof message !== "object" ||
    !("text" in message) ||
    typeof message.text !== "string"
  ) {
    return false;
  }
  const field = document.querySelector("textarea")!;
  field.value = message.text;
  field.select();
  respond(document.execCommand("copy"));
  return false;
});
