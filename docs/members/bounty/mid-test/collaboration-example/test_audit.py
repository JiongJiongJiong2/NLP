import unittest
from audit import delegation_ok, graph, recheck_ok


class AuditTests(unittest.TestCase):
    def test_graph(self):
        a = dict(id="rule", actor="researcher", targetIds=["p4"], dependsOn=[])
        b = dict(id="incident", actor="verifier", targetIds=["i64"], dependsOn=[])
        initial = {"nodes": [a, b]}
        self.assertEqual(graph(initial), graph({"nodes": [b, dict(a, id="renamed", instruction="reworded")]}))
        self.assertNotEqual(graph(initial), graph({"nodes": [a, dict(b, dependsOn=["rule"])]}))

    def test_delegation(self):
        request = dict(id="d", requester="researcher", recipient="verifier", targetIds=["x"])
        result = dict(id="d", status="delivered", helperUnit="h")
        helper = dict(unitId="h", actor="verifier", hash="abc", claims=[dict(targetId="x")])
        continuation = dict(actor="researcher", claims=[dict(explanation="Used abc for the expiry check")])
        self.assertTrue(delegation_ok(request, result, helper, continuation))
        self.assertFalse(delegation_ok(request, result, None, continuation))
        self.assertFalse(delegation_ok(request, result, helper, None))

    def test_recheck(self):
        before = dict(actor="researcher", hash="old", claims=["inclusive"])
        after = dict(actor="researcher", hash="new", claims=["exclusive"])
        review = dict(issue=True, packetHash="old")
        revision = dict(beforeHash="old", packetHash="new")
        recheck = dict(issue=False, beforeHash="old", packetHash="new")
        self.assertTrue(recheck_ok(review, revision, recheck, before, after))
        self.assertFalse(recheck_ok(review, revision, None, before, after))
        self.assertFalse(recheck_ok(review, revision, dict(recheck, packetHash="old"), before, after))
        self.assertFalse(recheck_ok(review, revision, recheck, before, dict(after, claims=before["claims"])))


if __name__ == "__main__":
    unittest.main()
