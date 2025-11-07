import torch._dynamo
import torch
from donut import DonutModel
from PIL import Image
from torchvision import transforms
from timm.data.constants import IMAGENET_DEFAULT_MEAN, IMAGENET_DEFAULT_STD
from ultralytics import YOLO
import numpy as np

torch._dynamo.config.suppress_errors = True


class Extractor:
    def __init__(self, models_path: str):
        self.device = "cuda" if torch.cuda.is_available() else "cpu"

        self.transform_portrait = transforms.Compose(
            [
                transforms.Resize((960, 1280)),
                transforms.ToTensor(),
                transforms.Normalize(IMAGENET_DEFAULT_MEAN, IMAGENET_DEFAULT_STD),
            ]
        )

        self.transform_landscape = transforms.Compose(
            [
                transforms.Resize((1280, 960)),
                transforms.ToTensor(),
                transforms.Normalize(IMAGENET_DEFAULT_MEAN, IMAGENET_DEFAULT_STD),
            ]
        )

        self.doc_classes = {
            "pass_front",
            "pass_back",
            "central",
            "karnataka",
            "gujarat",
            "pune",
            "neet",
        }
        self.rotation_classes = {"0", "90", "180", "270"}

        self.models = self._load_all_models(models_path)
        self._warmup_models()

    def _load_all_models(self, models_path: str):
        return {
            "pass_front": DonutModel.from_pretrained(f"{models_path}/pass_front")
            .half()
            .to(self.device)
            .eval(),
            "pass_back": DonutModel.from_pretrained(f"{models_path}/pass_back")
            .half()
            .to(self.device)
            .eval(),
            "certificate": DonutModel.from_pretrained(f"{models_path}/certificates")
            .half()
            .to(self.device)
            .eval(),
            "neet": DonutModel.from_pretrained(f"{models_path}/neet")
            .half()
            .to(self.device)
            .eval(),
            "YOLO": YOLO(f"{models_path}/yolo_class.pt"),
        }

    def _warmup_models(self):
        dummy_data = {
            "pass_front": (Image.new("RGB", (1280, 960), "white"), "<s_pass_front>"),
            "pass_back": (Image.new("RGB", (1280, 960), "white"), "<s_pass_back>"),
            "certificate": (Image.new("RGB", (960, 1280), "white"), "<s_certificates>"),
            "neet": (Image.new("RGB", (1280, 960), "white"), "<s_neet>"),
        }

        for model_name, (image, prompt) in dummy_data.items():
            try:
                self._run_model(model_name, image, prompt)
            except Exception as e:
                print(f"Ошибка при разогреве {model_name}: {e}")
        self._process_image_with_yolo(Image.new("RGB", (640, 480), "white"))

    def _get_transformed_image(self, image: Image.Image, model_name: str):
        if model_name in ["pass_front", "pass_back", "neet"]:
            transform = self.transform_landscape  # 1280x960
        else:
            transform = self.transform_portrait  # 960x1280

        tensor_image = transform(image).unsqueeze(0)
        if self.device == "cuda":
            tensor_image = tensor_image.half().to(self.device)

        return tensor_image

    def _bbox_center(self, x1, y1, x2, y2):
        return ((x1 + x2) / 2, (y1 + y2) / 2)

    def _bbox_distance(self, c1, c2):
        return np.linalg.norm(np.array(c1) - np.array(c2))

    def _process_image_with_yolo(self, image: Image.Image):
        image_np = np.array(image)
        results = self.models["YOLO"](image_np, save=False)

        if not results or not results[0].boxes:
            return image, "unknown"

        boxes = results[0].boxes
        names = results[0].names

        angle_boxes = []
        doc_boxes = []

        for box in boxes:
            cls_id = int(box.cls[0])
            cls_name = names[cls_id]

            if cls_name in self.rotation_classes:
                x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                center = self._bbox_center(x1, y1, x2, y2)
                angle = int(cls_name)
                conf = float(box.conf[0])
                angle_boxes.append((angle, conf, center))
            elif cls_name in self.doc_classes:
                x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                center = self._bbox_center(x1, y1, x2, y2)
                conf = float(box.conf[0])
                doc_type = cls_name
                doc_boxes.append((doc_type, conf, center, (x1, y1, x2, y2)))

        if not doc_boxes:
            return image, "unknown"

        doc_boxes.sort(key=lambda x: x[1], reverse=True)
        selected_doc = doc_boxes[0]
        doc_type = selected_doc[0]
        doc_bbox = selected_doc[3]

        matched_angle = 0
        if angle_boxes:
            doc_center = selected_doc[2]
            angle_boxes.sort(key=lambda x: self._bbox_distance(x[2], doc_center))
            matched_angle = angle_boxes[0][0]

        x1, y1, x2, y2 = doc_bbox
        cropped = image_np[y1:y2, x1:x2]
        pil_cropped = Image.fromarray(cropped)
        rotated = pil_cropped.rotate(-matched_angle, expand=True)

        return rotated, doc_type

    @torch.inference_mode()
    def _run_model(self, model_name: str, image: Image.Image, prompt: str) -> dict:
        tensor_image = self._get_transformed_image(image, model_name)

        return self.models[model_name].inference(
            image_tensors=tensor_image,
            prompt=prompt,
            return_json=True,
            return_attentions=False,
        )["predictions"][0]

    def process_document(self, image: Image.Image):
        processed_image, doc_type = self._process_image_with_yolo(image)

        if doc_type == "pass_front":
            front_data = self._run_model(
                "pass_front", processed_image, "<s_pass_front>"
            )
            return "passport", {"front": front_data, "back": {}}
        elif doc_type == "pass_back":
            back_data = self._run_model("pass_back", processed_image, "<s_pass_back>")
            return "passport", {"front": {}, "back": back_data}
        elif doc_type in ["central", "karnataka", "gujarat", "pune"]:
            result = self._run_model("certificate", processed_image, "<s_certificates>")
            result["type"] = doc_type
            return "certificate", result
        elif doc_type == "neet":
            result = self._run_model("neet", processed_image, "<s_neet>")
            return "neet", result
        else:
            return "unknown", {}
