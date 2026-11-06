"""Run selected official AgentBoard BabyAI environments locally, no W&B upload."""
import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import subprocess
import sys
import time

PIN = 'bb7255e2daf1989069a186dad9e53f70680961db'
REPO = Path(__file__).resolve().parents[2]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], text=True).strip()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--agentboard-root', required=True)
    parser.add_argument('--provider', choices=('mock', 'ust'), default='mock')
    parser.add_argument('--system', choices=('blackboard', 'single', 'both'), default='both')
    parser.add_argument('--seeds', type=int, nargs='+', default=[1234, 1235])
    parser.add_argument('--level', type=int, default=1)
    parser.add_argument('--max-steps', type=int, default=2)
    parser.add_argument('--max-model-calls', type=int, default=60)
    parser.add_argument('--output', default='runs/agentboard-' + time.strftime('%Y%m%d-%H%M%S'))
    parser.add_argument('--labels', help='Official data/babyai/test.jsonl for annotation progress scoring')
    args = parser.parse_args()
    if args.max_steps < 1 or args.max_model_calls < 1 or len(set(args.seeds)) != len(args.seeds):
        parser.error('Positive budgets and unique seeds required')
    upstream = Path(args.agentboard_root).resolve()
    if git(upstream, 'rev-parse', 'HEAD') != PIN or git(upstream, 'status', '--porcelain'):
        parser.error('Use the pinned, unmodified AgentBoard checkout: ' + PIN)
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=False)
    os.environ.setdefault('MPLCONFIGDIR', str(output / 'matplotlib-cache'))
    os.environ.setdefault('SDL_VIDEODRIVER', 'dummy')
    # Import only the official environment and Agent interfaces; avoid unrelated GPU backends.
    sys.path.insert(0, str(upstream / 'agentboard'))
    from environment import load_environment
    from adapter import PiBlackboardAgent
    systems = ['single', 'blackboard'] if args.system == 'both' else [args.system]
    config_file = REPO / 'configs' / ('mock.json' if args.provider == 'mock' else 'ust.example.json')
    prompts = json.loads((upstream / 'agentboard/prompts/VanillaAgent/babyai_vanilla_prompt.json').read_text())
    labels = []
    if args.labels:
        labels = [json.loads(line) for line in Path(args.labels).read_text().splitlines() if line.strip()]
        # Official task ordering is 28 levels x 4 seeds starting at 1234.
        if args.level != 1 or any(seed not in range(1234, 1238) for seed in args.seeds):
            parser.error('This adapter currently supports official annotated subset level 1, seeds 1234..1237')
    manifest = {
        'kind': 'offline-interface-smoke' if args.provider == 'mock' else 'exploratory-live-subset',
        'agentboard_commit': PIN, 'system_commit': git(REPO, 'rev-parse', 'HEAD'),
        'worktree_status': git(REPO, 'status', '--porcelain'),
        'level': args.level, 'seeds': args.seeds, 'systems': systems,
        'provider': args.provider, 'max_steps': args.max_steps, 'episode_model_call_budget': args.max_model_calls,
        'protocol': 'Each environment step starts a fresh task board; episode observation/action history is passed to every worker. All dispatcher/bid calls are counted.',
        'progress_metric': 'official subgoal annotations' if labels else 'unavailable (official annotation dataset not installed)',
        'mock_policy': 'Always check available actions; does not solve tasks' if args.provider == 'mock' else None,
        'python': sys.version, 'dependencies': {name: importlib.metadata.version(name) for name in ('numpy','gym','gymnasium','minigrid','matplotlib')},
        'hashes': {str(path.relative_to(REPO)): digest(path) for path in [
            config_file, REPO / 'package-lock.json', *sorted((REPO / 'src').rglob('*.ts')),
            *sorted((REPO / 'evaluation/agentboard').glob('*.ts')), *sorted((REPO / 'evaluation/agentboard').glob('*.py'))]},
        'environment_sha256': digest(upstream / 'agentboard/environment/babyai_env.py'),
        'prompt_sha256': digest(upstream / 'agentboard/prompts/VanillaAgent/babyai_vanilla_prompt.json'),
        'labels_sha256': digest(args.labels) if args.labels else None,
        'interpretation': 'Not an official full benchmark or a leaderboard submission; no W&B upload.',
    }
    manifest_path = output / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    (output / 'manifest.sha256').write_text(digest(manifest_path) + '  manifest.json\n')
    results = []
    # Interleave systems for each seed; same observable information and total call cap.
    for seed in args.seeds:
        for system in systems:
            episode_id = f'{system}-level{args.level}-seed{seed}'
            episode_output = output / episode_id
            episode_output.mkdir()
            subgoals = None
            if labels:
                annotation = labels[seed - 1234]
                subgoals = annotation.get('subgoals')
                if subgoals is None:
                    subgoals = [v for k, v in annotation.items() if 'subgoals' in k]
            env = load_environment('babyai', {'game_level': args.level, 'seed': seed,
                'max_episode_steps': args.max_steps, 'obs_to_reward': subgoals, 'difficulty': 'easy'})
            agent = PiBlackboardAgent(REPO, episode_output, args.provider, system, args.max_model_calls)
            agent.reset(env._get_goal(), env._get_obs())
            trajectory = [{'observation': env._get_obs()}]
            valid = 0
            done = False
            progress = 0.0
            started = time.perf_counter()
            try:
                for step in range(args.max_steps):
                    ok, action = agent.run(prompts)
                    if not ok:
                        trajectory.append({'agent_error': agent.last_error})
                        break
                    obs, progress, done, info = env.step(action)
                    valid += int(bool(info.get('action_is_valid', False)))
                    trajectory.append({'action': action, 'observation': obs, 'done': bool(done),
                        'progress_rate': float(progress) if labels else None, 'action_is_valid': bool(info.get('action_is_valid', False))})
                    agent.update(action, obs)
                    if done:
                        break
            finally:
                env.env.close()
            actions = sum('action' in item for item in trajectory)
            row = {'episode': episode_id, 'system': system, 'seed': seed, 'success': bool(done),
                'progress_rate': float(progress) if labels else None,
                'grounding_accuracy': valid / actions if actions else 0.0,
                'environment_steps': actions, 'elapsed_seconds': time.perf_counter() - started,
                'model_calls': agent.used_model_calls,
                'tool_calls': sum(item.get('usage', {}).get('toolCalls', 0) for item in agent.decisions),
                'tokens': sum(item.get('usage', {}).get('totalTokens', 0) for item in agent.decisions)
                    if agent.decisions and all(item.get('tokenUsageAvailable') for item in agent.decisions) else None,
                'error': agent.last_error,
                'infrastructure_error': any(item.get('infrastructureError', False) for item in agent.decisions)}
            (episode_output / 'trajectory.json').write_text(json.dumps({'goal': agent.goal, 'steps': trajectory, 'decisions': agent.decisions}, indent=2) + '\n')
            results.append(row)
            print(json.dumps(row), flush=True)
    summary = {'kind': manifest['kind'], 'episodes': results, 'systems': {}}
    for system in systems:
        rows = [row for row in results if row['system'] == system]
        summary['systems'][system] = {'episodes': len(rows), 'success_rate': sum(row['success'] for row in rows) / len(rows),
            'progress_rate': sum(row['progress_rate'] for row in rows) / len(rows) if labels else None,
            'mean_grounding_accuracy': sum(row['grounding_accuracy'] for row in rows) / len(rows),
            'mean_elapsed_seconds': sum(row['elapsed_seconds'] for row in rows) / len(rows),
            'model_calls': sum(row['model_calls'] for row in rows),
            'infrastructure_errors': sum(row['infrastructure_error'] for row in rows)}
    (output / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
    print('Results:', output)
    return 1 if any(row['infrastructure_error'] for row in results) else 0


if __name__ == '__main__':
    raise SystemExit(main())
