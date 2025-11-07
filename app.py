import os
import json
import tempfile
import asyncio
import pandas as pd
import hashlib
import zipfile
import mimetypes

from datetime import datetime
from io import BytesIO
from fastapi import FastAPI, Form, File, UploadFile, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import FileResponse
from starlette.websockets import WebSocketDisconnect
from PIL import Image
from pdf2image import convert_from_bytes
from extractor import Extractor

app = FastAPI()

app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


extractor = Extractor(models_path="models")
certificate_classes = {"gujarat", "pune", "central", "karnataka"}

progress_dict = {}
client_progress_events = {}
pdf_cache = {}
pdf_cache_lock = asyncio.Lock()


def get_file_hash(file_bytes):
    return hashlib.md5(file_bytes).hexdigest()


async def convert_pdf_to_images(
    pdf_bytes, first_page=1, last_page=1, use_pdftocairo=True
):
    file_hash = get_file_hash(pdf_bytes)

    async with pdf_cache_lock:
        if file_hash in pdf_cache:
            return pdf_cache[file_hash]

    images = await asyncio.to_thread(
        convert_from_bytes,
        pdf_bytes,
        first_page=first_page,
        last_page=last_page,
        use_pdftocairo=use_pdftocairo,
        dpi=150,
    )

    if images:
        async with pdf_cache_lock:
            if len(pdf_cache) > 20:
                oldest_key = next(iter(pdf_cache))
                del pdf_cache[oldest_key]
            pdf_cache[file_hash] = images

    return images


async def process_file(uploaded_file: UploadFile):
    try:
        if uploaded_file.content_type == "application/pdf":
            images = await convert_pdf_to_images(
                await uploaded_file.read(),
                first_page=1,
                last_page=1,
                use_pdftocairo=True,
            )
            img = images[0] if images else None
        elif uploaded_file.content_type.startswith("image/"):
            img_bytes = await uploaded_file.read()
            img = Image.open(BytesIO(img_bytes)).convert("RGB")
        else:
            return None

        return img if img is not None else None
    except Exception as e:
        print(f"Ошибка обработки файла {uploaded_file.filename}: {e}")
        return None


async def classify_images(images):
    return await asyncio.gather(
        *(asyncio.to_thread(extractor.process_document, img) for img in images)
    )


def update_progress(client_id, progress, operation):
    progress_dict[client_id] = {"progress": progress, "operation": operation}
    if client_id in client_progress_events:
        client_progress_events[client_id].set()


async def extract_data(*files: UploadFile, client_id: str, progress_info: dict):
    base_progress = progress_info["base_progress"]
    total_units = progress_info["total_units"]
    step_progress = 100 / total_units / 3

    current_progress = base_progress - (100 / total_units) + step_progress
    update_progress(client_id, int(current_progress), "Обработка файлов")

    image_tasks = [process_file(file) for file in files]
    images = await asyncio.gather(*image_tasks)
    images = [img for img in images if img is not None]

    if not images:
        return {}, {}, {}, []

    current_progress += step_progress
    update_progress(client_id, current_progress, "Извлечение информации")

    classes_and_results = await classify_images(images)

    current_progress += step_progress

    update_progress(client_id, current_progress, "Компоновка данных")

    classifications = [cr[0] for cr in classes_and_results]
    results = [cr[1] for cr in classes_and_results]

    passport_results = {"front": {}, "back": {}}
    certificate_results = {}
    neet_results = {}

    for cls, res in zip(classifications, results):
        if cls == "passport":
            if "front" in res and res["front"]:
                passport_results["front"].update(res["front"])
            if "back" in res and res["back"]:
                passport_results["back"].update(res["back"])
        elif cls == "certificate":
            certificate_results.update(res)
        elif cls == "neet":
            neet_results.update(res)

    combined_passport = {**passport_results["front"], **passport_results["back"]}

    return combined_passport, certificate_results, neet_results, classifications

    # tasks = {}
    # certificate_type = ""

    # for img, cls in zip(images, classifications):
    #     cls_lower = cls.lower()
    #     if "passport" in cls_lower:
    #         tasks["passport"] = loop.run_in_executor(
    #             None, extractor.extract_from_passport, img
    #         )
    #     elif cls_lower in certificate_classes:
    #         tasks["certificate"] = loop.run_in_executor(
    #             None, extractor.extract_from_certificate, img
    #         )
    #         certificate_type = cls_lower
    #     elif "neet" in cls_lower:
    #         tasks["neet"] = loop.run_in_executor(None, extractor.extract_from_neet, img)

    # def get_task(key):
    #     if key in tasks:
    #         return tasks[key]
    #     else:
    #         fut = asyncio.Future()
    #         fut.set_result({})
    #         return fut

    # update_progress(client_id, 75, "Извлечение данных из документов")

    # passport_results, certificate_results, neet_results = await asyncio.gather(
    #     get_task("passport"),
    #     get_task("certificate"),
    #     get_task("neet"),
    # )

    # if isinstance(certificate_results, dict):
    #     certificate_results["type"] = certificate_type
    # else:
    #     certificate_results = {}

    # if not isinstance(neet_results, dict):
    #     neet_results = {}

    # if not isinstance(passport_results, dict):
    #     passport_results = {}

    # return (
    #     passport_results,
    #     certificate_results,
    #     neet_results,
    #     classifications,
    # )


def save_xlsx(data, file_name):
    if isinstance(data, dict):
        data = [data]

    headers = [
        # Паспорт
        "Фамилия",
        "Фамилия (eng)",
        "Имя",
        "Имя (eng)",
        "Отчество",
        "Отчество (eng)",
        "Дата рождения",
        "Пол",
        "Место рождения",
        "Адрес",
        "Серия",
        "Номер",
        "Дата выдачи",
        "Дата окончания",
        # NEET
        "Имя NEET",
        "Год NEET",
        "Баллы NEET",
        "Категория NEET",
        "Рейтинг в категории",
        "Рейтинг по Индии",
        # Аттестат
        "Имя (аттестат)",
        "Тип образования",
        "Учреждение",
        "Тип документа",
        "Серия (аттестат)",
        "Номер (аттестат)",
        "Дата выдачи (аттестат)",
    ]

    rows = []
    for person in data:
        passport = person.get("passport_data", {})
        cert = person.get("certificate_data", {}).get("main_information", {})
        neet = person.get("neet_data", {})
        row = [
            passport.get("surname", ""),
            passport.get("surname_eng", ""),
            passport.get("name", ""),
            passport.get("name_eng", ""),
            passport.get("patronymic", ""),
            passport.get("patronymic_eng", ""),
            passport.get("birth_date", ""),
            passport.get("gender", ""),
            passport.get("birth_place", ""),
            passport.get("address", ""),
            passport.get("series", ""),
            passport.get("number", ""),
            passport.get("issue_date", ""),
            passport.get("expiry_date", ""),
            neet.get("name", ""),
            neet.get("neet_year", ""),
            neet.get("total_marks", ""),
            neet.get("category", ""),
            neet.get("category_rank", ""),
            neet.get("india_rank", ""),
            cert.get("name", ""),
            cert.get("type", ""),
            cert.get("institution", ""),
            cert.get("document_type", ""),
            cert.get("series", ""),
            cert.get("number", ""),
            cert.get("issue_date", ""),
        ]
        rows.append(row)

    df = pd.DataFrame(rows, columns=headers)
    df.to_excel(file_name, index=False)


def check_names_match(passport, certificate, neet):
    certificate_name = certificate.get("main_information", {}).get("name", "").split()
    neet_name = neet.get("candidates_name", "").split()

    neet_first_name = neet_name[0] if neet_name else ""
    neet_last_name = neet_name[1] if len(neet_name) >= 2 else ""
    certificate_first_name = certificate_name[0] if certificate_name else ""
    certificate_last_name = certificate_name[1] if len(certificate_name) >= 2 else ""
    passport_first_name = passport.get("name", "")
    passport_last_name = passport.get("surname", "")

    names_match = False

    if passport_first_name and passport_last_name:
        if (
            passport_first_name.lower()
            == certificate_first_name.lower()
            == neet_first_name.lower()
            and passport_last_name.lower()
            == certificate_last_name.lower()
            == neet_last_name.lower()
        ):
            names_match = True
    return names_match


@app.websocket("/ws/progress")
async def progress_ws(websocket: WebSocket):
    await websocket.accept()
    client_id = websocket.query_params.get("client_id", "default")
    client_progress_events[client_id] = asyncio.Event()
    try:
        while True:
            await client_progress_events[client_id].wait()
            if client_id in progress_dict:
                await websocket.send_json(progress_dict[client_id])
            client_progress_events[client_id].clear()
    except (asyncio.CancelledError, WebSocketDisconnect):
        print(f"WebSocket отменён для клиента {client_id}")
    finally:
        client_progress_events.pop(client_id, None)
        progress_dict.pop(client_id, None)
        await websocket.close()


@app.post("/extract-text/")
async def extract_text(files: list[UploadFile] = File(...), client_id: str = Form(...)):
    results = []
    total_units = 0

    for file in files:
        file_bytes = await file.read()
        if zipfile.is_zipfile(BytesIO(file_bytes)):
            with zipfile.ZipFile(BytesIO(file_bytes), "r") as zip_ref:
                total_units += len(
                    {name.split("/")[0] for name in zip_ref.namelist() if "/" in name}
                )
        else:
            total_units += 1
        file.file.seek(0)

    if total_units == 0:
        return results

    processed_units = 0

    for file in files:
        file_bytes = await file.read()
        if zipfile.is_zipfile(BytesIO(file_bytes)):
            with tempfile.TemporaryDirectory() as temp_dir:
                with zipfile.ZipFile(BytesIO(file_bytes), "r") as zip_ref:
                    zip_ref.extractall(temp_dir)
                for root, dirs, _ in os.walk(temp_dir):
                    for dir_name in dirs:
                        processed_units += 1
                        base_progress = int((processed_units / total_units) * 100)
                        dir_path = os.path.join(root, dir_name)
                        dir_files = [
                            os.path.join(dir_path, f)
                            for f in os.listdir(dir_path)
                            if os.path.isfile(os.path.join(dir_path, f))
                        ]
                        upload_files = [
                            UploadFile(
                                filename=os.path.basename(f),
                                file=open(f, "rb"),
                                headers={
                                    "content-type": mimetypes.guess_type(f)[0]
                                    or "application/octet-stream"
                                },
                            )
                            for f in dir_files
                        ]
                        try:
                            progress_info = {
                                "base_progress": base_progress,
                                "total_units": total_units,
                                "is_zip": True,
                            }

                            (passport, cert, neet, classifications) = (
                                await extract_data(
                                    *upload_files,
                                    client_id=client_id,
                                    progress_info=progress_info,
                                )
                            )
                            results.append(
                                {
                                    "dir_name": dir_name,
                                    "file_classes": classifications,
                                    "passport_data": passport,
                                    "certificate_data": cert,
                                    "neet_data": neet,
                                    "matches": {
                                        "names_match": check_names_match(
                                            passport, cert, neet
                                        )
                                    },
                                }
                            )
                        finally:
                            for uf in upload_files:
                                uf.file.close()
        else:
            processed_units += 1
            base_progress = int((processed_units / total_units) * 100)

            file_copy = UploadFile(
                filename=file.filename, file=BytesIO(file_bytes), headers=file.headers
            )

            progress_info = {
                "base_progress": base_progress,
                "total_units": total_units,
                "is_zip": False,
            }

            (
                passport,
                cert,
                neet,
                classifications,
            ) = await extract_data(
                file_copy, client_id=client_id, progress_info=progress_info
            )
            results.append(
                {
                    "dir_name": file.filename,
                    "file_classes": classifications,
                    "passport_data": passport,
                    "certificate_data": cert,
                    "neet_data": neet,
                    "matches": {"names_match": check_names_match(passport, cert, neet)},
                }
            )

    return results


@app.post("/save-data/")
async def save_data(request: Request):
    data = await request.json()
    save_dir = "saved_files"
    if not os.path.exists(save_dir):
        os.makedirs(save_dir)

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    file_name = f"{timestamp}"
    json_path = f"{save_dir}/{file_name}.json"
    xlsx_path = f"{save_dir}/{file_name}.xlsx"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=4)

    save_xlsx(data, xlsx_path)

    return {
        "message": "JSON файл сохранен",
        "json_url": f"/download/{file_name}.json",
        "xlsx_url": f"/download/{file_name}.xlsx",
        "file_name": file_name,
    }


@app.get("/download/{filename}")
async def download_file(filename: str):
    filepath = os.path.join("saved_files", filename)
    if os.path.exists(filepath):
        return FileResponse(
            filepath, filename=filename, media_type="application/octet-stream"
        )
    return {"error": "Файл не найден"}


@app.get("/")
async def read_root(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app, host="0.0.0.0", port=8101
    )  # ssl_keyfile="key.pem", ssl_certfile="cert.pem")
