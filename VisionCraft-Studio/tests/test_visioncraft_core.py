import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from PIL import Image

import gradio_app
import visioncraft_utils


class VisionCraftCoreTests(unittest.TestCase):
    def test_local_config_path_resolution_prefers_env_var(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            target = root / "weights" / "model.pth"
            target.parent.mkdir(parents=True)
            target.write_bytes(b"ok")

            old_value = visioncraft_utils.os.environ.get("VISIONCRAFT_TEST_WEIGHT")
            visioncraft_utils.os.environ["VISIONCRAFT_TEST_WEIGHT"] = str(target)
            try:
                resolved = visioncraft_utils.resolve_existing_file(
                    root,
                    "missing.pth",
                    env_var="VISIONCRAFT_TEST_WEIGHT",
                )
            finally:
                if old_value is None:
                    visioncraft_utils.os.environ.pop("VISIONCRAFT_TEST_WEIGHT", None)
                else:
                    visioncraft_utils.os.environ["VISIONCRAFT_TEST_WEIGHT"] = old_value

            self.assertEqual(resolved, target)

    def test_cancelled_status_detection(self):
        self.assertTrue(visioncraft_utils.is_cancelled_status(gradio_app.build_cancelled_markdown()))
        self.assertFalse(visioncraft_utils.is_cancelled_status("### 运行状态"))

    def test_commercial_report_export_writes_bundle(self):
        before = Image.new("RGB", (32, 32), "navy")
        result = Image.new("RGB", (32, 32), "green")
        mask = Image.new("RGB", (32, 32), "white")

        report_path, status, assets_html = gradio_app.export_commercial_report(
            before,
            result,
            mask,
            "### test status",
        )

        report = Path(report_path)
        self.assertTrue(report.exists())
        self.assertTrue((report.parent / "original.png").exists())
        self.assertTrue((report.parent / "result.png").exists())
        self.assertTrue((report.parent / "mask.png").exists())
        self.assertIn("商业报告导出完成", status)
        self.assertIn("最近导出资产", assets_html)

    def test_compare_slider_label_clicks_match_before_after_views(self):
        before = Image.new("RGB", (32, 32), "navy")
        result = Image.new("RGB", (32, 32), "green")

        html = gradio_app.build_compare_slider_html(before, result)

        self.assertIn("vc-compare-before-img", html)
        self.assertIn("vc-compare-after", html)
        self.assertIn("class=\"vc-compare-pill before\"", html)
        self.assertIn("class=\"vc-compare-pill after\"", html)
        self.assertIn("const value=100", html)
        self.assertIn("const value=0", html)
        self.assertIn("vc-compare-divider", html)
        self.assertIn("vc-compare-handle", html)
        self.assertIn("vc-compare-bottom-slider", html)
        self.assertIn("vc-compare-range-overlay", html)
        self.assertIn("vc-compare-range-bottom", html)
        self.assertIn("--vc-compare-pos: 50", html)
        self.assertIn("closest('.vc-compare')", html)
        self.assertIn("style.setProperty('--vc-compare-pos', value)", html)

    def test_add_files_to_queue_clears_upload_input_for_continuous_adds(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            first = Path(temp_dir) / "first.png"
            second = Path(temp_dir) / "second.png"
            Image.new("RGB", (32, 32), "red").save(first)
            Image.new("RGB", (32, 32), "blue").save(second)

            queue, _dashboard, upload_value = gradio_app.add_files_to_queue(
                [SimpleNamespace(name=str(first))],
                [],
            )
            self.assertIsNone(upload_value)

            queue, _dashboard, upload_value = gradio_app.add_files_to_queue(
                [SimpleNamespace(name=str(second))],
                queue,
            )

            self.assertIsNone(upload_value)
            self.assertEqual([item["name"] for item in queue], ["first.png", "second.png"])

    def test_queue_cancel_continues_to_next_item(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            image_paths = []
            for index, color in enumerate(["red", "blue"]):
                path = Path(temp_dir) / f"{index}.png"
                Image.new("RGB", (32, 32), color).save(path)
                image_paths.append(str(path))

            calls = {"count": 0}

            def fake_run_grounded_sam_ui(**_kwargs):
                calls["count"] += 1
                if calls["count"] == 1:
                    return None, None, gradio_app.build_cancelled_markdown()
                return (
                    Image.new("RGB", (32, 32), "green"),
                    Image.new("RGB", (32, 32), "white"),
                    "### ok",
                )

            original = gradio_app.run_grounded_sam_ui
            gradio_app.run_grounded_sam_ui = fake_run_grounded_sam_ui
            try:
                queue = [
                    {"id": "a", "name": "cancel.png", "path": image_paths[0], "status": gradio_app.QUEUE_STATUS_PENDING},
                    {"id": "b", "name": "success.png", "path": image_paths[1], "status": gradio_app.QUEUE_STATUS_PENDING},
                ]
                events = list(
                    gradio_app.run_queued_tasks(
                        queue,
                        "",
                        "seg",
                        "",
                        0.3,
                        0.25,
                        0.5,
                        "merge",
                        "split",
                        "test-session",
                        [],
                    )
                )
            finally:
                gradio_app.run_grounded_sam_ui = original

            final_queue = events[-1][5]
            self.assertEqual(final_queue[0]["status"], gradio_app.QUEUE_STATUS_CANCELLED)
            self.assertEqual(final_queue[1]["status"], gradio_app.QUEUE_STATUS_DONE)
            self.assertIsNotNone(events[-1][0])

    def test_automask_mode_does_not_require_grounding_backend(self):
        image = Image.new("RGB", (64, 64), "white")
        mask = Image.new("L", (64, 64), "white")

        original_ensure_cuda_available = gradio_app.ensure_cuda_available
        original_ensure_grounding_backend = gradio_app.ensure_grounding_backend
        original_ensure_sam_components = gradio_app.ensure_sam_components
        original_move_primary_models_to = gradio_app.move_primary_models_to
        original_run_automask_task = gradio_app.run_automask_task
        try:
            gradio_app.ensure_cuda_available = lambda: None

            def fail_grounding_backend():
                raise AssertionError("automask should not load grounding backend")

            gradio_app.ensure_grounding_backend = fail_grounding_backend
            gradio_app.ensure_sam_components = lambda: ("sam", object(), "automask-generator")
            gradio_app.move_primary_models_to = lambda _device: None
            gradio_app.run_automask_task = lambda image_pil, _generator: (image_pil, mask, 2)

            result_image, mask_image, status = gradio_app.run_grounded_sam_ui(
                input_image=image,
                text_prompt="",
                task_type="automask",
                inpaint_prompt="",
                box_threshold=0.3,
                text_threshold=0.25,
                iou_threshold=0.5,
                inpaint_mode="merge",
                scribble_mode="split",
                session_id="test-automask",
            )
        finally:
            gradio_app.ensure_cuda_available = original_ensure_cuda_available
            gradio_app.ensure_grounding_backend = original_ensure_grounding_backend
            gradio_app.ensure_sam_components = original_ensure_sam_components
            gradio_app.move_primary_models_to = original_move_primary_models_to
            gradio_app.run_automask_task = original_run_automask_task

        self.assertIsNotNone(result_image)
        self.assertIs(mask_image, mask)
        self.assertIn("sam-automask", status)

    def test_scribble_mode_does_not_require_grounding_backend(self):
        image = Image.new("RGB", (64, 64), "white")
        mask = Image.new("L", (64, 64), "white")

        original_ensure_cuda_available = gradio_app.ensure_cuda_available
        original_ensure_grounding_backend = gradio_app.ensure_grounding_backend
        original_ensure_sam_components = gradio_app.ensure_sam_components
        original_move_primary_models_to = gradio_app.move_primary_models_to
        original_run_scribble_task = gradio_app.run_scribble_task
        try:
            gradio_app.ensure_cuda_available = lambda: None

            def fail_grounding_backend():
                raise AssertionError("scribble should not load grounding backend")

            gradio_app.ensure_grounding_backend = fail_grounding_backend
            gradio_app.ensure_sam_components = lambda: ("sam", "predictor", object())
            gradio_app.move_primary_models_to = lambda _device: None
            gradio_app.run_scribble_task = lambda image_pil, _scribble, _predictor, _mode: (image_pil, mask)

            result_image, mask_image, status = gradio_app.run_grounded_sam_ui(
                input_image={"image": image, "mask": mask},
                text_prompt="",
                task_type="scribble",
                inpaint_prompt="",
                box_threshold=0.3,
                text_threshold=0.25,
                iou_threshold=0.5,
                inpaint_mode="merge",
                scribble_mode="split",
                session_id="test-scribble",
            )
        finally:
            gradio_app.ensure_cuda_available = original_ensure_cuda_available
            gradio_app.ensure_grounding_backend = original_ensure_grounding_backend
            gradio_app.ensure_sam_components = original_ensure_sam_components
            gradio_app.move_primary_models_to = original_move_primary_models_to
            gradio_app.run_scribble_task = original_run_scribble_task

        self.assertIsNotNone(result_image)
        self.assertIs(mask_image, mask)
        self.assertIn("sam-scribble", status)


    def test_pipeline_result_invalidates_downstream_on_image_change(self):
        state = gradio_app.PipelineState(image_id="image-a")
        state.detections = [{"label": "cat"}]
        state.masks = ["mask"]
        state.result_image = "result"

        changed = state.with_image("image-b")

        self.assertEqual(changed.image_id, "image-b")
        self.assertEqual(changed.detections, [])
        self.assertEqual(changed.masks, [])
        self.assertIsNone(changed.result_image)

    def test_pipeline_result_preserves_downstream_for_same_image(self):
        state = gradio_app.PipelineState(
            image_id="image-a",
            detections=[{"label": "cat"}],
            masks=["mask"],
            result_image="result",
        )

        unchanged = state.with_image("image-a")

        self.assertIs(unchanged, state)
        self.assertEqual(unchanged.detections, [{"label": "cat"}])

    def test_pipeline_error_exposes_recovery_action(self):
        error = gradio_app.PipelineError(
            code="no_detections",
            message="未检测到目标。",
            recovery="降低检测阈值或调整提示词后重试。",
        )

        self.assertEqual(error.code, "no_detections")
        self.assertIn("调整提示词", error.user_message)

    def test_sam_embedding_cache_reuses_same_image(self):
        class FakePredictor:
            def __init__(self):
                self.calls = 0

            def set_image(self, _image):
                self.calls += 1

        predictor = FakePredictor()
        cache = gradio_app.SamEmbeddingCache()
        image = Image.new("RGB", (16, 16), "white")

        first = cache.ensure_image(predictor, image)
        second = cache.ensure_image(predictor, image.copy())

        self.assertFalse(first)
        self.assertTrue(second)
        self.assertEqual(predictor.calls, 1)

    def test_sam_embedding_cache_invalidates_changed_image(self):
        class FakePredictor:
            def __init__(self):
                self.calls = 0

            def set_image(self, _image):
                self.calls += 1

        predictor = FakePredictor()
        cache = gradio_app.SamEmbeddingCache()

        cache.ensure_image(predictor, Image.new("RGB", (16, 16), "white"))
        reused = cache.ensure_image(
            predictor,
            Image.new("RGB", (16, 16), "black"),
        )

        self.assertFalse(reused)
        self.assertEqual(predictor.calls, 2)


if __name__ == "__main__":
    unittest.main()
