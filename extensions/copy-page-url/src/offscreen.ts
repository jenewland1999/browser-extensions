chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  const field = document.querySelector("textarea")!;
  field.value = message.text;
  field.select();
  respond(document.execCommand("copy"));
});
