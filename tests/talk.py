"""Answers a command that asks questions, as a person at a terminal would."""
import os
import subprocess


def talk(command, answer, most=200):
    """Runs `command` and gives `answer(question)` to each question. Returns all that it said."""
    run = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={**os.environ, "PATH": ""})
    said, since = b"", 0
    for _ in range(most):
        while more := os.read(run.stdout.fileno(), 65536):
            said += more
            if said.endswith((b"> ", b"] ")):
                break
        if not more:
            break
        question, since = said[since:].decode(), len(said)
        run.stdin.write(f"{answer(question)}\n".encode())
        run.stdin.flush()
    else:
        run.kill()
    run.stdin.close()
    run.wait()
    return said.decode()
