export const months = {
  JANUARY: "01",
  FEBRUARY: "02",
  MARCH: "03",
  APRIL: "04",
  MAY: "05",
  JUNE: "06",
  JULY: "07",
  AUGUST: "08",
  SEPTEMBER: "09",
  OCTOBER: "10",
  NOVEMBER: "11",
  DECEMBER: "12",
};

export const knownClasses = [
  "passport",
  "neet",
  "gujarat",
  "pune",
  "central",
  "karnataka",
];

export const mimeToType = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "text/plain": "Text",
  "application/msword": "Word",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "Word",
};

export const errorFields = {
  passErrorField: document.querySelector("form#passport>span.error"),
  certErrorField: document.querySelector("form#certificate>span.error"),
  passErrors: [],
  certErrors: [],

  formatErrors(errors) {
    if (!errors || errors.length === 0) return "";
    const errorString = errors.join(", ").toLowerCase();

    return errorString.charAt(0).toUpperCase() + errorString.slice(1) + ".";
  },

  clearAll() {
    this.passErrors = [];
    this.certErrors = [];
    this.passErrorField.textContent = "";
    this.certErrorField.textContent = "";
  },

  updateDisplay() {
    this.passErrorField.textContent = this.formatErrors(this.passErrors);
    this.certErrorField.textContent = this.formatErrors(this.certErrors);
    this.passErrorField.style.display = "block";
    this.certErrorField.style.display = "block";
  },
};

export const nextButtons = document.querySelectorAll(".next-page");
export const prevButtons = document.querySelectorAll(".prev-page");
export const fileInput = document.getElementById("default-file-input");
export const uploadedFilesSection = document.querySelector(".uploaded-files");
export const loadingSpinner = document.getElementById("loading-spinner");
export const downloadContainer = document.querySelector(
  ".download-files__inner"
);
export const homeButton = document.querySelector(".home-page");
export const clientId = crypto.randomUUID();
export const progressSocket = new WebSocket(
  `ws://localhost:8101/ws/progress?client_id=${clientId}`
);
