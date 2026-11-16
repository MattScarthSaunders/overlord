The objective of this project is to make a ui/ux for agent control. Currently, it's all text based, and utterly lacks any fun or whimsy. This is fine and expected, however I want to make my day-to-day work of interactive with LLMs/Agents a lot more fun.

The project should loosely cover two elements:

1. A visual interface
2. Agent personality control, generation and refinement.

OUT OF SCOPE: individual project harnesses. The project is not intended to house other projects, it is effectively a skin over the top of existing functionality.

## A visual interface

The interface should be straightforward: a graphical, 2d-or-3d ui that contains the agent's workspaces personified by small, cute, characters. 

Initially, this can be simple. A white page with a face for each cursor/claude/codex workspace.

Each of these characters should be interactable elements on the screen. On a long hover (2s), it should show basic information about their 'personality'. On a click, it should 'open' that character to show the active workspace threads as named sub-characters (all with same personality), then each of those should show the last 'thought' above their heads, and there should be a 'go to workspace' button which opens the workspace in vscode.

It should have a cog wheel in a corner to access settings (agent connections initially if required)

## Agent personality control

Agent personality should be controlled centrally, and generated on a per-workspace basis. The user should be able to re-generate the personality of each of the agents. The personality of the agents should NEVER affect their ability to perform tasks. This is a fun, whimsical layer, not ability control.

Personality should have several aspects to it that can be generated in a pseudo-random way. We want the personalities to be convincing. For inspiration on how this can be achieved, look at the chat gpt tts llm controls where you can specify different aspects of the character.

For example, a character could be sleepy, clumsy, happy, sarcastic, but we might want to omit angry and sad.

They might also be cute, professional, robotic, sardonic, philosophical, etc.

Then, they would eventually have 'visual' aspects to their personality, though that will come later and not in this first iteration.

## Tech

You have freedom to choose the most appropriate way of building this. The outcome is what is important - the user must be able to launch a desktop program either via an icon or cmd which has a screen with the above on it. It must be able to connect to cursor/claude/codex, retrieve existing workspaces and threads, allow organisation of that, allow multiple threads for each workspace, etc. Essentially, mirroring the chat interfaces of those agents but fronting it with the characters for each.
