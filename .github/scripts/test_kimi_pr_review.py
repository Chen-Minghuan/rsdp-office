import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import kimi_pr_review as review


class InitialReviewTest(unittest.TestCase):
    def setUp(self):
        self.pull = {
            "number": 42, "state": "open", "draft": False, "changed_files": 1,
            "created_at": "2026-11-30T00:00:00Z",
            "base": {"ref": "test", "sha": "b" * 40},
            "head": {"ref": "fix/layout", "sha": "a" * 40, "repo": {"id": 10}},
        }
        self.run = {
            "path": f"{review.TRIGGER_PATH}@refs/pull/42/merge",
            "head_branch": "fix/layout", "head_repository": {"id": 10, "full_name": "fork/office"},
            "pull_requests": [], "created_at": "2026-11-30T00:00:01Z",
        }
        self.file = {
            "filename": "layout.py", "additions": 1, "deletions": 1,
            "patch": "@@ -7,2 +9,2 @@\n context\n-old\n+new",
        }
        self.finding = {
            "path": "layout.py", "side": "RIGHT", "line": 10,
            "severity": "中", "body": "操作会报错 @everyone",
        }

    def test_fork_signal_requires_matching_repository_and_target(self):
        other_repo = {**self.pull, "head": {**self.pull["head"], "repo": {"id": 999}}}
        main_pull = {**self.pull, "base": {"ref": "main"}}
        with patch.object(review, "github_api", return_value=[other_repo, main_pull, self.pull]) as api:
            self.assertEqual(review.find_pull_request(self.run), 42)
            self.assertIn("head=fork%3Afix%2Flayout", api.call_args.args[0])
            self.assertIsNone(review.find_pull_request({**self.run, "pull_requests": [{"number": 41}]}))
            self.assertIsNone(review.find_pull_request({**self.run, "path": ".github/workflows/other.yml"}))

    def test_patch_anchors_exclude_context_and_partial_patches(self):
        partial = {**self.file, "filename": "partial.py", "additions": 2}
        diffs, anchors = review.build_review_input([self.file, partial])
        self.assertEqual([file["path"] for file in diffs], ["layout.py"])
        self.assertEqual(anchors, {"layout.py": {("LEFT", 8), ("RIGHT", 10)}})
        findings = [self.finding, self.finding, {**self.finding, "line": 9},
                    {**self.finding, "line": 8, "side": "LEFT"}]
        comments, rejected = review.review_comments(findings, anchors)
        self.assertEqual([(item["side"], item["line"]) for item in comments], [("RIGHT", 10), ("LEFT", 8)])
        self.assertEqual(rejected, 2)
        self.assertNotIn("@everyone", comments[0]["body"])

    @patch.dict("os.environ", {"MOONSHOT_API_KEY": "test-key"})
    def test_posts_one_review_with_summary_and_valid_inline_comment(self):
        api_responses = [[self.pull], self.pull, [], [self.file], self.pull, self.pull, {}]
        response = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
            "summary": "一项布局回归", "findings": [self.finding],
        })}}]}
        with patch.object(review, "github_api", side_effect=api_responses) as api, \
                patch.object(review, "request_json", return_value=response) as kimi:
            review.run_review(self.run)
        kimi.assert_called_once()
        self.assertEqual(kimi.call_args.args[:2], (review.MOONSHOT_URL, "test-key"))
        model_payload = kimi.call_args.kwargs["payload"]
        self.assertEqual(model_payload["response_format"], {"type": "json_object"})
        self.assertIn("RIGHT 10", model_payload["messages"][1]["content"])
        self.assertEqual(api.call_args.args, ("pulls/42/reviews",))
        posted = api.call_args.kwargs["payload"]
        self.assertEqual(posted["event"], "COMMENT")
        self.assertEqual(posted["commit_id"], self.pull["head"]["sha"])
        self.assertIn("一项布局回归", posted["body"])
        self.assertEqual(posted["comments"][0]["line"], 10)

    def test_duplicate_run_stops_before_reading_diff_or_calling_kimi(self):
        bot_review = {"state": "COMMENTED", "body": review.REVIEW_MARKER, "user": {"login": "github-actions[bot]"}}
        with patch.object(review, "github_api", side_effect=[[self.pull], self.pull, [bot_review]]) as api, \
                patch.object(review, "get_review") as kimi:
            review.run_review(self.run)
        self.assertEqual(api.call_count, 3)
        kimi.assert_not_called()

    @patch.dict("os.environ", {"MOONSHOT_API_KEY": ""})
    def test_missing_key_and_changed_snapshot_do_not_publish(self):
        changed = {**self.pull, "head": {**self.pull["head"], "sha": "c" * 40}}
        for snapshot, expected in [(self.pull, "MOONSHOT_API_KEY"), (changed, "changed while reading")]:
            with self.subTest(expected=expected), \
                    patch.object(review, "github_api", side_effect=[[self.pull], self.pull, [], [self.file], snapshot]), \
                    patch.object(review, "publish") as publish, patch.object(review, "get_review") as kimi:
                with self.assertRaisesRegex(ValueError, expected):
                    review.run_review(self.run)
                publish.assert_not_called()
                kimi.assert_not_called()

    def test_unavailable_inline_anchors_fall_back_to_same_snapshot_summary(self):
        error = HTTPError("https://api.github.com", 422, "invalid anchor", None, None)
        comments, _ = review.review_comments([self.finding], {"layout.py": {("RIGHT", 10)}})
        with patch.object(review, "github_api", side_effect=[error, {}]) as api:
            review.publish("pulls/42", self.pull["head"]["sha"], review.REVIEW_MARKER, comments)
        fallback = api.call_args.kwargs["payload"]
        self.assertNotIn("comments", fallback)
        self.assertIn("layout.py (RIGHT 10)", fallback["body"])
        self.assertEqual(fallback["event"], "COMMENT")


if __name__ == "__main__":
    unittest.main()
