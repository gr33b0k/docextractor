import {
  fileInput,
  uploadedFilesSection,
  loadingSpinner,
  nextButtons,
  prevButtons,
  months,
  mimeToType,
  clientId,
  progressSocket,
  downloadContainer,
  knownClasses,
  homeButton,
} from "./constants.js";

let currentPersonIndex = 0;
let extractedData = [];

progressSocket.onmessage = function (e) {
  const data = JSON.parse(e.data);

  document.getElementById("progress-bar").style.width = `${data.progress}%`;
  document.getElementById("progress-text").textContent = data.operation;
};

progressSocket.onopen = function () {
  console.log("WebSocket соединение установлено");
};

progressSocket.onerror = function (error) {
  console.error("Ошибка WebSocket:", error);
};

progressSocket.onclose = function () {
  console.log("WebSocket соединение закрыто");
};

function convertDateToInputFormat(dateString) {
  if (!dateString) return "";
  const monthYearMatch = dateString.match(/^([A-Za-z]+)-(\d{2})$/);
  if (monthYearMatch) {
    const monthName = monthYearMatch[1].toUpperCase();
    const year = "20" + monthYearMatch[2];
    const monthNumber = months[monthName];

    if (monthNumber) {
      const daysInMonth = new Date(
        year,
        parseInt(monthNumber, 10),
        0
      ).getDate();
      const randomDay = Math.floor(Math.random() * daysInMonth) + 1;
      const formattedDay = randomDay.toString().padStart(2, "0");
      return `${year}-${monthNumber}-${formattedDay}`;
    } else {
      console.error("Неизвестный месяц:", monthName);
      return "";
    }
  }

  dateString = dateString.replace(/[\.\-\\]/g, "/");

  const dateParts = dateString.split("/");
  if (dateParts.length !== 3) {
    console.error("Неверный формат даты:", dateString);
    return "";
  }

  let [day, month, year] = dateParts;
  if (!day || !month || !year) {
    console.error("Недостающие части в дате:", dateString);
    return "";
  }

  day = day.padStart(2, "0");
  month = month.padStart(2, "0");
  if (year.length !== 4) {
    console.error("Неверный год:", year);
    return "";
  }

  return `${year}-${month}-${day}`;
}

async function getData(fileInput) {
  try {
    let files = fileInput.files;
    loadingSpinner.classList.remove("hidden");

    const formData = new FormData();
    for (let file of files) {
      formData.append("files", file);
    }
    formData.append("client_id", clientId);
    console.log(formData);

    const response = await fetch(`http://localhost:8101/extract-text/`, {
      method: "POST",
      body: formData,
    });

    extractedData = await response.json();
    console.log(extractedData);

    generateAllPersonPages(extractedData);
    showPersonPage(0);

    loadingSpinner.classList.add("hidden");
  } catch (error) {
    console.error("Error fetching data:", error);
    alert("Произошла ошибка при загрузке файлов.");
    loadingSpinner.classList.add("hidden");

    document
      .querySelectorAll(".page-content")
      .forEach((el) => el.classList.remove("active"));

    const uploadPage = document.querySelector(
      ".page-content:not([data-person-index])"
    );
    if (uploadPage) uploadPage.classList.add("active");
  }
}

async function formToJson(event) {
  event.preventDefault();

  const allData = collectAllPersonsData();
  console.log(allData);

  try {
    const response = await fetch(`http://localhost:8101/save-data/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(allData),
    });
    const result = await response.json();

    downloadContainer.innerHTML = "";

    [
      { name: `${result.file_name}.json`, url: result.json_url },
      { name: `${result.file_name}.xlsx`, url: result.xlsx_url },
    ].forEach((file) => {
      const fileWrapper = document.createElement("div");
      fileWrapper.classList.add("file-wrapper");
      const extension = file.name.split(".").pop().toUpperCase();
      fileWrapper.innerHTML = `
        <div class="file-extension">${extension}</div>
        <div class="file-name">${file.name}</div>
        <a href="${file.url}" download class="file-download">
          <svg width="25" height="25" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 15V3M12 15L8 11M12 15L16 11M21 15V19C21 20.1046 20.1046 21 19 21H5C3.89543 21 3 20.1046 3 19V15"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </a>
        `;
      downloadContainer.appendChild(fileWrapper);
    });

    document
      .querySelectorAll(".page-content")
      .forEach((el) => el.classList.remove("active"));

    const savePage = document.getElementById("save-files-page");
    if (savePage) savePage.classList.add("active");
  } catch (error) {
    console.error("Ошибка при сохранении JSON:", error);
    alert("Произошла ошибка при сохранении файла.");
  }
}

function collectAllPersonsData() {
  const pages = document.querySelectorAll(".page-content[data-person-index]");
  const result = [];

  pages.forEach((page, idx) => {
    // Паспорт
    const passport = {
      surname: page.querySelector(`#passSurname-${idx}`)?.value || "",
      surname_eng: page.querySelector(`#passSurnameEng-${idx}`)?.value || "",
      name: page.querySelector(`#passName-${idx}`)?.value || "",
      name_eng: page.querySelector(`#passNameEng-${idx}`)?.value || "",
      patronymic: page.querySelector(`#passPatronymic-${idx}`)?.value || "",
      patronymic_eng:
        page.querySelector(`#passPatronymicEng-${idx}`)?.value || "",
      birth_date: page.querySelector(`#passBirthDate-${idx}`)?.value || "",
      gender: page.querySelector(`#male-${idx}`)?.checked
        ? "M"
        : page.querySelector(`#female-${idx}`)?.checked
        ? "F"
        : "",
      address: page.querySelector(`#passAddress-${idx}`)?.value || "",
      birth_place: page.querySelector(`#passBirthPlace-${idx}`)?.value || "",
      series: page.querySelector(`#passSeries-${idx}`)?.value || "",
      number: page.querySelector(`#passNumber-${idx}`)?.value || "",
      issue_date: page.querySelector(`#passIssueDate-${idx}`)?.value || "",
      expiry_date: page.querySelector(`#passExpiryDate-${idx}`)?.value || "",
    };

    // Аттестат
    const certificate = {
      main_information: {
        type:
          page.querySelector(`#educationType-${idx}`)?.value === "secondary"
            ? "Среднее общее образование"
            : "Среднее полное общее образование",
        name: page.querySelector(`#certName-${idx}`)?.value || "",
        institution: page.querySelector(`#institutionName-${idx}`)?.value || "",
        document_type: page.querySelector(`#documentType-${idx}`)?.value || "",
        series: page.querySelector(`#certSeries-${idx}`)?.value || "",
        number: page.querySelector(`#certNumber-${idx}`)?.value || "",
        issue_date: page.querySelector(`#certIssueDate-${idx}`)?.value || "",
      },
    };

    // NEET
    const neet = {
      name: page.querySelector(`#neetName-${idx}`)?.value || "",
      neet_year: page.querySelector(`#neetYear-${idx}`)?.value || "",
      total_marks: page.querySelector(`#neetMarks-${idx}`)?.value || "",
      category: page.querySelector(`#neetCategory-${idx}`)?.value || "",
      category_rank:
        page.querySelector(`#neetCategoryRank-${idx}`)?.value || "",
      india_rank: page.querySelector(`#neetIndiaRank-${idx}`)?.value || "",
    };

    result.push({
      passport_data: passport,
      certificate_data: certificate,
      neet_data: neet,
    });
  });

  return result;
}

document.addEventListener("DOMContentLoaded", () => {
  nextButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      if (currentPersonIndex < extractedData.length - 1) {
        showPersonPage(currentPersonIndex + 1);
      }
    });
  });

  prevButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      if (currentPersonIndex > 0) {
        showPersonPage(currentPersonIndex - 1);
      }
    });
  });

  document
    .getElementById("processButton")
    .addEventListener("click", async (event) => {
      event.preventDefault();
      await getData(fileInput);
    });
});

homeButton.addEventListener("click", (e) => {
  e.preventDefault();
  window.location.reload();
});

fileInput.addEventListener("change", async (event) => {
  const currFiles = Array.from(fileInput.files);
  const newFiles = Array.from(event.target.files);
  const filesCombined = [...currFiles, ...newFiles];
  const dataTransfer = new DataTransfer();
  filesCombined.forEach((file) => dataTransfer.items.add(file));
  fileInput.files = dataTransfer.files;
  console.log(fileInput.files);
  updateUploadedFilesList(fileInput.files);
});

function updateUploadedFilesList(files) {
  uploadedFilesSection.innerHTML = "";

  if (files.length > 0) {
    uploadedFilesSection.style.display = "block";

    Array.from(files).forEach((file, index) => {
      const fileWrapper = document.createElement("div");
      const fileName = document.createElement("div");
      const fileExtension = document.createElement("div");
      const removeButton = document.createElement("button");

      fileWrapper.classList.add("file-wrapper");
      fileExtension.classList.add("file-extension");
      fileName.classList.add("file-name");
      removeButton.classList.add("file-remove");

      const extension = mimeToType[file.type] || file.name.split(".").pop();

      fileExtension.textContent = extension.toUpperCase();
      fileName.textContent = file.name;

      removeButton.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
      `;
      removeButton.type = "button";

      removeButton.addEventListener("click", (e) => {
        e.preventDefault();
        removeFile(index);
      });

      fileWrapper.appendChild(fileExtension);
      fileWrapper.appendChild(fileName);
      fileWrapper.appendChild(removeButton);

      uploadedFilesSection.appendChild(fileWrapper);
    });
  } else {
    uploadedFilesSection.style.display = "none";
  }
}

function removeFile(index) {
  const files = Array.from(fileInput.files);
  files.splice(index, 1);

  const dataTransfer = new DataTransfer();
  files.forEach((file) => dataTransfer.items.add(file));
  fileInput.files = dataTransfer.files;

  updateUploadedFilesList(fileInput.files);
}

function formatErrors(errors) {
  if (!errors || errors.length === 0) return "";
  const errorString = errors.join(", ").toLowerCase();
  return errorString.charAt(0).toUpperCase() + errorString.slice(1) + ".";
}

function createDataPage(data, index, total, dirName) {
  const page = document.createElement("div");
  page.className = "page-content";
  page.dataset.personIndex = index;

  const h2 = document.createElement("h2");
  h2.className = "page-title";
  h2.textContent = `Набор документов ${dirName}`;
  page.appendChild(h2);

  const resultForm = document.createElement("form");
  resultForm.className = "result-form";

  const passErrors = [];
  const certErrors = [];
  const neetErrors = [];

  if (data.matches && data.matches.names_match === false) {
    passErrors.push("ФИО в документах не совпадают");
    certErrors.push("ФИО в документах не совпадают");
    neetErrors.push("ФИО в документах не совпадают");
  }

  // Паспорт
  const passportTitle = document.createElement("h2");
  passportTitle.className = "page-subtitle";
  passportTitle.textContent = "Паспорт";
  resultForm.appendChild(passportTitle);

  const passportErrors = document.createElement("span");
  passportErrors.className = "error";
  const passportUndetected =
    !data.passport_data || Object.keys(data.passport_data).length === 0;
  if (passportUndetected) {
    passErrors.push("Паспорт не распознан или не найден");
  }

  passportErrors.style.display = "block";
  resultForm.appendChild(passportErrors);
  passportErrors.textContent = formatErrors(passErrors);

  resultForm.appendChild(passportErrors);

  const fioGroup = document.createElement("div");
  fioGroup.className = "input-group";
  fioGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passSurname-${index}">Фамилия</label>
      <input type="text" name="passSurname" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passSurname-${index}" value="" />
    </div>
    <div class="input-group__item">
      <label for="passName-${index}">Имя</label>
      <input type="text" name="passName" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passName-${index}" value="" />
    </div>
    <div class="input-group__item">
      <label for="passPatronymic-${index}">Отчество</label>
      <input type="text" name="passPatronymic" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passPatronymic-${index}" value="" />
    </div>
  `;
  resultForm.appendChild(fioGroup);

  const fioEngGroup = document.createElement("div");
  fioEngGroup.className = "input-group";
  fioEngGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passSurnameEng-${index}">Фамилия (лат.)</label>
      <input type="text" name="passSurnameEng" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passSurnameEng-${index}" value="${
    data.passport_data?.surname || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="passNameEng-${index}">Имя (лат.)</label>
      <input type="text" name="passNameEng" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passNameEng-${index}" value="${data.passport_data?.name || ""}" />
    </div>
    <div class="input-group__item">
      <label for="passPatronymicEng-${index}">Отчество (лат.)</label>
      <input type="text" name="passPatronymicEng" class=${
        !data.matches.names_match && !passportUndetected ? "error-field" : ""
      } id="passPatronymicEng-${index}" value="${
    data.passport_data?.patronymic || ""
  }" />
    </div>
  `;
  resultForm.appendChild(fioEngGroup);

  const birthGroup = document.createElement("div");
  birthGroup.className = "input-group";
  birthGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passBirthDate-${index}">Дата рождения</label>
      <input type="date" name="passBirthDate" id="passBirthDate-${index}" value="${
    convertDateToInputFormat(data.passport_data?.birth_date) || ""
  }" />
    </div>
    <div class="input-group__item">
      <span class="gender-title">Пол: </span>
      <div class="gender-group">
        <input type="radio" name="gender-${index}" id="male-${index}" value="M" ${
    data.passport_data?.gender === "M" ? "checked" : ""
  } />
        <label for="male-${index}">Мужской</label>
        <input type="radio" name="gender-${index}" id="female-${index}" value="F" ${
    data.passport_data?.gender === "F" ? "checked" : ""
  } />
        <label for="female-${index}">Женский</label>
      </div>
    </div>
  `;
  resultForm.appendChild(birthGroup);

  const birthPlaceGroup = document.createElement("div");
  birthPlaceGroup.className = "input-group";
  birthPlaceGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passBirthPlace-${index}">Место рождения</label>
      <input type="text" name="passBirthPlace" id="passBirthPlace-${index}" value="${
    data.passport_data?.birth_place || ""
  }" />
    </div>
  `;
  resultForm.appendChild(birthPlaceGroup);

  let fullAddress = data.passport_data?.address_line1
    ? data.passport_data?.address_line1 +
      " " +
      data.passport_data?.address_line2 +
      " " +
      data.passport_data?.address_line3
    : "";

  const addressGroup = document.createElement("div");
  addressGroup.className = "input-group";
  addressGroup.innerHTML = `
   <div class="input-group__item">
     <label for="passAddress-${index}">Адрес регистрации</label>
     <input type="text" name="passAddress" id="passAddress-${index}" value="${fullAddress}" />
   </div>
  `;
  resultForm.appendChild(addressGroup);

  const seriesGroup = document.createElement("div");
  seriesGroup.className = "input-group";
  seriesGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passSeries-${index}">Серия</label>
      <input type="text" name="passSeries" id="passSeries-${index}" value="${
    data.passport_data?.series || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="passNumber-${index}">Номер</label>
      <input type="text" name="passNumber" id="passNumber-${index}" value="${
    data.passport_data?.number || ""
  }" />
    </div>
  `;
  resultForm.appendChild(seriesGroup);

  const issueGroup = document.createElement("div");
  issueGroup.className = "input-group";
  issueGroup.innerHTML = `
    <div class="input-group__item">
      <label for="passIssueDate-${index}">Дата выдачи</label>
      <input type="date" name="passIssueDate" id="passIssueDate-${index}" value="${
    convertDateToInputFormat(data.passport_data?.issue_date) || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="passExpiryDate-${index}">Дата окончания</label>
      <input type="date" name="passExpiryDate" id="passExpiryDate-${index}" value="${
    convertDateToInputFormat(data.passport_data?.expiry_date) || ""
  }" />
    </div>
  `;
  resultForm.appendChild(issueGroup);

  // Аттестат
  const certTitle = document.createElement("h2");
  certTitle.className = "page-subtitle";
  certTitle.textContent = "Аттестат";
  resultForm.appendChild(certTitle);

  const certificateErrors = document.createElement("span");
  certificateErrors.className = "error";
  const certificateUndetected =
    !data.certificate_data || Object.keys(data.certificate_data).length === 0;
  if (certificateUndetected) {
    certErrors.push("Аттестат не распознан или не найден");
  }
  certificateErrors.textContent = formatErrors(certErrors);
  certificateErrors.style.display = "block";
  resultForm.appendChild(certificateErrors);

  const eduTypeGroup = document.createElement("div");
  eduTypeGroup.className = "input-group";
  eduTypeGroup.innerHTML = `
    <div class="input-group__item">
      <label for="educationType-${index}">Тип образования</label>
      <select name="educationType" id="educationType-${index}">
        <option value="secondary" ${
          ["gujarat", "central"].includes(data.certificate_data?.type)
            ? "selected"
            : ""
        }>Cреднее общее образование</option>
        <option value="secondary-full" ${
          ["pune", "karnataka"].includes(data.certificate_data?.type)
            ? "selected"
            : ""
        }>Среднее полное общее образование</option>
      </select>
    </div>
  `;
  resultForm.appendChild(eduTypeGroup);

  const certNameGroup = document.createElement("div");
  certNameGroup.className = "input-group";
  certNameGroup.innerHTML = `
    <div class="input-group__item">
      <label for="certName-${index}">Имя</label>
      <input type="text" name="certName" class=${
        !data.matches.names_match && certificateUndetected ? "error-field" : ""
      } id="certName-${index}" value="${
    data.certificate_data?.main_information?.name || ""
  }" />
    </div>
  `;
  resultForm.appendChild(certNameGroup);

  const instGroup = document.createElement("div");
  instGroup.className = "input-group";
  instGroup.innerHTML = `
    <div class="input-group__item">
      <label for="institutionName-${index}">Оконченное УЗ</label>
      <input type="text" name="institutionName" id="institutionName-${index}" value="${
    data.certificate_data?.main_information?.school || ""
  }" />
    </div>
  `;
  resultForm.appendChild(instGroup);

  const docGroup = document.createElement("div");
  docGroup.className = "input-group";
  docGroup.innerHTML = `
    <div class="input-group__item">
      <label for="documentType-${index}">Документ об образовании</label>
      <input type="text" name="documentType" id="documentType-${index}" value="${
    data.certificate_data?.main_information?.document_type || "Аттестат"
  }" />
    </div>
    <div class="input-group__item">
      <label for="certSeries-${index}">Серия</label>
      <input type="text" name="certSeries" id="certSeries-${index}" value="${
    data.certificate_data?.main_information?.series || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="certNumber-${index}">Номер</label>
      <input type="text" name="certNumber" id="certNumber-${index}" value="${
    data.certificate_data?.main_information?.number || ""
  }" />
    </div>
  `;
  resultForm.appendChild(docGroup);

  const certIssueGroup = document.createElement("div");
  certIssueGroup.className = "input-group";
  certIssueGroup.innerHTML = `
    <div class="input-group__item">
      <label for="certIssueDate-${index}">Дата выдачи</label>
      <input type="date" name="certIssueDate" id="certIssueDate-${index}" value="${
    convertDateToInputFormat(data.certificate_data?.main_information?.date) ||
    ""
  }" />
    </div>
  `;
  resultForm.appendChild(certIssueGroup);

  // NEET
  const neetTitle = document.createElement("h2");
  neetTitle.className = "page-subtitle";
  neetTitle.textContent = "NEET";
  resultForm.appendChild(neetTitle);

  const neetErrorsSpan = document.createElement("span");
  neetErrorsSpan.className = "error";
  const neetUndetected =
    !data.neet_data || Object.keys(data.neet_data).length === 0;
  if (neetUndetected) {
    neetErrors.push("NEET не распознан или не найден");
  }
  neetErrorsSpan.textContent = formatErrors(neetErrors);
  neetErrorsSpan.style.display = "block";
  resultForm.appendChild(neetErrorsSpan);

  const neetNameGroup = document.createElement("div");
  neetNameGroup.className = "input-group";
  neetNameGroup.innerHTML = `
    <div class="input-group__item">
      <label for="neetName-${index}">Имя</label>
      <input type="text" name="neetName" class=${
        !data.matches.names_match && neetUndetected ? "error-field" : ""
      } id="neetName-${index}" value="${
    data.neet_data?.candidates_name || ""
  }" />
    </div>
  `;
  resultForm.appendChild(neetNameGroup);

  const neetYearGroup = document.createElement("div");
  neetYearGroup.className = "input-group";
  neetYearGroup.innerHTML = `
    <div class="input-group__item">
      <label for="neetYear-${index}">Год</label>
      <input type="text" name="neetYear" id="neetYear-${index}" value="${
    data.neet_data?.neet_year || ""
  }" />
    </div>
  `;
  resultForm.appendChild(neetYearGroup);

  const neetMarksGroup = document.createElement("div");
  neetMarksGroup.className = "input-group";
  neetMarksGroup.innerHTML = `
    <div class="input-group__item">
      <label for="neetMarks-${index}">Баллы</label>
      <input type="text" name="neetMarks" id="neetMarks-${index}" value="${
    data.neet_data?.total_marks || ""
  }" />
    </div>
  `;
  resultForm.appendChild(neetMarksGroup);

  const neetCatGroup = document.createElement("div");
  neetCatGroup.className = "input-group";
  neetCatGroup.innerHTML = `
    <div class="input-group__item">
      <label for="neetCategory-${index}">Категория</label>
      <input type="text" name="neetCategory" id="neetCategory-${index}" value="${
    data.neet_data?.category || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="neetCategoryRank-${index}">Рейтинг в категории</label>
      <input type="text" name="neetCategoryRank" id="neetCategoryRank-${index}" value="${
    data.neet_data?.category_rank || ""
  }" />
    </div>
    <div class="input-group__item">
      <label for="neetIndiaRank-${index}">Рейтинг по Индии</label>
      <input type="text" name="neetIndiaRank" id="neetIndiaRank-${index}" value="${
    data.neet_data?.india_rank || ""
  }" />
    </div>
  `;

  resultForm.appendChild(neetCatGroup);

  page.appendChild(resultForm);

  const btnsDiv = document.createElement("div");
  btnsDiv.className = "data-page-buttons";

  if (index === 0) {
    const uploadBtn = document.createElement("button");
    uploadBtn.type = "button";
    uploadBtn.className = "prev-page";
    uploadBtn.textContent = "Загрузка файлов";
    btnsDiv.appendChild(uploadBtn);
  } else {
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "prev-page";
    prevBtn.textContent = "Предыдущий набор";
    btnsDiv.appendChild(prevBtn);
  }

  if (index < total - 1) {
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "next-page";
    nextBtn.textContent = "Следующий набор";
    btnsDiv.appendChild(nextBtn);
  }

  if (index === total - 1) {
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.id = "save-button";
    saveBtn.classList.add("next-page");
    saveBtn.textContent = "Сохранить";
    btnsDiv.appendChild(saveBtn);
  }

  page.appendChild(btnsDiv);
  return page;
}

function generateAllPersonPages(dataArray) {
  document
    .querySelectorAll(".page-content[data-person-index]")
    .forEach((el) => el.remove());
  document
    .querySelectorAll(".page-content")
    .forEach((el) => el.classList.remove("active"));

  const container = document.querySelector(".main-content__inner");

  dataArray.forEach((data, idx) => {
    const page = createDataPage(data, idx, dataArray.length, data.dir_name);
    container.appendChild(page);
  });

  showPersonPage(0);
}

function showPersonPage(index) {
  document
    .querySelectorAll(".page-content[data-person-index]")
    .forEach((el, idx) => {
      el.classList.toggle("active", idx === index);
    });
  document
    .querySelectorAll(".page-content:not([data-person-index])")
    .forEach((el) => {
      el.classList.remove("active");
    });
  currentPersonIndex = index;
}

document
  .querySelector(".main-content__inner")
  .addEventListener("click", (event) => {
    if (event.target.classList.contains("next-page")) {
      event.preventDefault();
      if (currentPersonIndex < extractedData.length - 1) {
        showPersonPage(currentPersonIndex + 1);
      }
    }
    if (event.target.classList.contains("prev-page")) {
      event.preventDefault();
      if (event.target.id == "back-to-data") {
        const dataPages = document.querySelectorAll(
          ".page-content[data-person-index]"
        );
        document
          .querySelectorAll(".page-content")
          .forEach((el) => el.classList.remove("active"));
        if (dataPages.length > 0) {
          dataPages[dataPages.length - 1].classList.add("active");
          currentPersonIndex = dataPages.length - 1;
        }
        return;
      }
      if (currentPersonIndex > 0) {
        showPersonPage(currentPersonIndex - 1);
      } else {
        document
          .querySelectorAll(".page-content")
          .forEach((el) => el.classList.remove("active"));
        document
          .querySelector(".page-content:not([data-person-index])")
          .classList.add("active");
      }
    }
    if (event.target.id === "save-button") {
      event.preventDefault();
      formToJson(event);
    }
  });
