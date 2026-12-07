import json
import subprocess
import unittest
from unittest.mock import patch
from adapter import PiBlackboardAgent


class AdapterTests(unittest.TestCase):
    def agent(self):
        agent = PiBlackboardAgent('.', '/private/tmp/agentboard-test', max_model_calls=3)
        agent.reset('goal', 'initial observation')
        return agent

    @patch('adapter.subprocess.run')
    def test_history_budget_and_episode_reset(self, run):
        run.return_value = subprocess.CompletedProcess([], 0, json.dumps({
            'ok': True, 'action': 'turn left', 'usage': {'modelCalls': 3}}), '')
        agent = self.agent()
        self.assertEqual(agent.run(), (True, 'turn left'))
        agent.update('turn left', 'new observation')
        self.assertEqual(len(agent.history), 2)
        self.assertEqual(agent.run(), (False, ''))
        self.assertEqual(run.call_count, 1)
        agent.reset('new goal', 'reset observation')
        self.assertEqual(agent.used_model_calls, 0)
        self.assertEqual(agent.decisions, [])
        self.assertEqual(len(agent.history), 1)

    @patch('adapter.subprocess.run')
    def test_failure_not_retried_and_usage_preserved(self, run):
        run.return_value = subprocess.CompletedProcess([], 0, json.dumps({
            'ok': False, 'error': 'bad JSON answer', 'usage': {'modelCalls': 2}}), '')
        agent = self.agent()
        self.assertEqual(agent.run(), (False, ''))
        self.assertEqual(agent.used_model_calls, 2)
        self.assertEqual(run.call_count, 1)

    @patch('adapter.subprocess.run')
    def test_timeout_and_invalid_output_are_explicit(self, run):
        run.side_effect = subprocess.TimeoutExpired('node', 1)
        agent = self.agent()
        self.assertEqual(agent.run(), (False, ''))
        self.assertTrue(agent.decisions[0]['infrastructureError'])
        run.side_effect = None
        run.return_value = subprocess.CompletedProcess([], 1, '', '')
        agent.reset('goal', 'obs')
        self.assertEqual(agent.run(), (False, ''))
        self.assertTrue(agent.decisions[0]['infrastructureError'])


if __name__ == '__main__':
    unittest.main()
