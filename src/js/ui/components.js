export function escapeHTML(value) {
  if (value === undefined || value === null) {
    return "";
  }

  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function loadingState(label) {
  if (!label) {
    label = "Loading...";
  }

  return `
    <div class="col-span-full flex flex-col items-center justify-center py-16 text-gray-500">
      <div class="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600 mb-4"></div>
      <p>${escapeHTML(label)}</p>
    </div>
  `;
}

export function emptyState(title, message) {
  if (!title) {
    title = "No results found";
  }

  if (!message) {
    message = "Try searching for something else";
  }

  return `
    <div class="empty-state col-span-full flex flex-col items-center justify-center py-14 text-center">
      <div class="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
        <i class="fa-solid fa-search text-gray-400 text-2xl"></i>
      </div>
      <p class="text-gray-600 text-lg font-semibold">${escapeHTML(title)}</p>
      <p class="text-gray-400 text-sm mt-2">${escapeHTML(message)}</p>
    </div>
  `;
}

export function errorState(message) {
  if (!message) {
    message = "Something went wrong";
  }

  return `
    <div class="col-span-full rounded-xl border border-red-200 bg-red-50 p-8 text-center text-red-700">
      <i class="fa-solid fa-triangle-exclamation text-2xl mb-3"></i>
      <p class="font-semibold">Unable to load data</p>
      <p class="text-sm mt-1">${escapeHTML(message)}</p>
    </div>
  `;
}

export function toast(message, type) {
  const oldToast = document.querySelector("#app-toast");

  if (oldToast) {
    oldToast.remove();
  }

  let colorClass = "bg-emerald-600";
  let iconClass = "fa-circle-check";

  if (type === "error") {
    colorClass = "bg-red-600";
    iconClass = "fa-circle-exclamation";
  }

  const toastElement = document.createElement("div");
  toastElement.id = "app-toast";
  toastElement.className = `toast-notification fixed bottom-6 right-6 z-50 ${colorClass} text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-2`;
  toastElement.innerHTML = `<i class="fa-solid ${iconClass}"></i><span>${escapeHTML(message)}</span>`;

  document.body.append(toastElement);

  window.setTimeout(function () {
    toastElement.remove();
  }, 3000);
}
