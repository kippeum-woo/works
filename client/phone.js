const status = document.querySelector("#join-status");
const form = document.querySelector("#join-form");
const codeInput = document.querySelector("#code");
const error = document.querySelector("#join-error");
const camera = document.querySelector("#camera");
const photo = document.querySelector("#photo");
const uploadStatus = document.querySelector("#upload-status");

let joined = "";

const pathCode = location.pathname.split("/").filter(Boolean)[1] || "";
if (/^\d{6}$/.test(pathCode)) {
  codeInput.value = pathCode;
  join(pathCode);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  join(codeInput.value.trim());
});

photo.addEventListener("change", () => {
  const file = photo.files && photo.files[0];
  if (file) upload(file);
  photo.value = "";
});

async function join(code) {
  error.classList.add("hidden");
  camera.classList.add("hidden");
  joined = "";
  if (!/^\d{6}$/.test(code)) {
    showError("Enter the 6-digit code from the game screen.");
    return;
  }
  status.textContent = "Checking the session…";
  try {
    const response = await fetch(`/sessions/${code}`);
    if (!response.ok) {
      showError("That code is expired or invalid. Enter the code shown on the open game.");
      return;
    }
    joined = code;
    status.textContent = "Joined. Photograph an object and it will appear on the game screen.";
    form.classList.add("hidden");
    camera.classList.remove("hidden");
    uploadStatus.textContent = "";
  } catch {
    showError("Could not reach the session. Check the code and try again.");
  }
}

function showError(message) {
  error.textContent = message;
  error.classList.remove("hidden");
  status.textContent = "The session could not be joined.";
  form.classList.remove("hidden");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "ghost";
  retry.textContent = "Try another code";
  retry.addEventListener("click", () => {
    error.classList.add("hidden");
    codeInput.focus();
    retry.remove();
  });
  if (!error.nextElementSibling || error.nextElementSibling.id !== "retry-code") {
    retry.id = "retry-code";
    error.after(retry);
  }
}

async function upload(file) {
  uploadStatus.classList.remove("error", "good");
  uploadStatus.textContent = "Sending photo…";
  const body = new FormData();
  body.append("photo", file, file.name || "object.jpg");
  try {
    const response = await fetch(`/sessions/${joined}/photos`, { method: "POST", body });
    if (response.status === 404) {
      camera.classList.add("hidden");
      form.classList.remove("hidden");
      showError("That code is expired or invalid. Enter the code shown on the open game.");
      return;
    }
    if (!response.ok) {
      uploadStatus.textContent = "The photo was rejected. Try another shot.";
      uploadStatus.classList.add("error");
      return;
    }
    uploadStatus.textContent = "Sent. You can photograph another object.";
    uploadStatus.classList.add("good");
  } catch {
    uploadStatus.textContent = "Sending failed. Try the photo again.";
    uploadStatus.classList.add("error");
  }
}
