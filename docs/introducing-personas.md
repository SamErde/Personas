# Introducing the Personas Extension for Visual Studio Code

![One person. Many personas. Every VS Code profile is you, optimized for a different job.](../assets/content/blog-hero.png)

I keep a Writing profile in VS Code for Markdown and documentation, and a Default profile that's fully decked out for PowerShell. Before Personas, whenever I found an extension I wanted in both, I'd switch profiles just to see where I'd already installed it. Wouldn't it be easier if I could see them side by side?

That's why I built Personas! It started as a way to manage extensions across VS Code profiles. Now it also helps me find my PowerShell profile scripts and check the Git name and email configured for the repo I'm working in. [Install Personas from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=SamErde.personas) if you'd like to play along.

<p>
  <a href="images/overview.png"><img src="images/overview.png" alt="The Personas sidebar beside the Extension Matrix in a dark theme" width="49%" /></a>
  <a href="images/matrix-light.png"><img src="images/matrix-light.png" alt="The Extension Matrix comparing Default, TypeScript, and Writing profiles in VS Code's Light Modern theme" width="49%" /></a>
</p>

*Select either screenshot to open it full size.*

## One person, a few different setups

I want Markdown tooling and a spell checker when I'm writing. I even switch to a light theme (*gasp!*). My .NET and TypeScript projects have their own profiles because I reach for a different set of extensions in each. VS Code profiles let me keep those extensions, settings, snippets, and keyboard shortcuts together.

Then there's everything around the editor. PowerShell loads different startup scripts depending on the edition and host. Git can use a different email address depending on where I cloned the repo. If you've ever caught yourself about to commit to a public repo with your work email, you know why I like to see that up front.

I think of each setup as a persona. I'm still me, but my editor, shell, and Git identity can look a little different depending on what I'm doing. Personas brings those pieces together in one place.

## Extension Matrix

Each VS Code profile gets a column and each extension gets a row. Check or clear a cell to install or uninstall an extension in that profile. Hover over the extension name for details and actions to install it in every profile or remove it from every profile.

![The Extension Matrix filtered to Formatters and Linters, with the active filters shown as removable chips](images/matrix-filtered.png)

You can search by extension name, ID, or publisher and filter by category, publisher, or install source. Each filter option shows how many extensions it matches. You can also group the rows alphabetically or by publisher. The matrix follows your VS Code theme (including high contrast) and supports keyboard navigation and screen readers.

A few things you might miss on the first pass:

- With a folder or workspace open, the **Current workspace** column shows the extension status that VS Code reports for it.
- Orphan review shows which extensions are still on disk even though no profile uses them. You can choose which folders to move to the Trash.

## PowerShell Profiles

Ever wonder which PowerShell profile you actually put that function in? The **PowerShell Profiles** view groups scripts by edition, labels them by host and scope, and lists them in load order. Select a script to open it, or expand the missing locations to create one. The row menu can also copy the path, reveal the file, or move it to the Trash after you confirm.

![The PowerShell Profiles view listing PowerShell profile scripts by edition, host, and scope](images/sidebar-powershell-profiles.png)

PowerShell 7 is supported on Windows, macOS, and Linux. On Windows, you can also see Windows PowerShell 5.1 and ISE profiles. Personas finds installations first, then asks the detected executables for their profile paths in the background with `-NoProfile`. That helps it find the right location when your Documents folder is redirected (to OneDrive, for example). You can turn off those background probes in **User Settings** with `personas.powerShellProfiles.allowRuntimeDiscovery`.

## Git Configuration

I keep my work clones under `~/Code/Work/` and use Git's `includeIf` to give them a different commit email. My setup looks roughly like this.

```ini
# ~/.gitconfig
[user]
    name = Your Name
    email = you@personal.example

[includeIf "gitdir:~/Code/Work/"]
    path = ~/.gitconfig-work
```

```ini
# ~/.gitconfig-work
[user]
    email = you@work.example
```

The **Git Configuration** view shows the configured `user.name` and `user.email` for the current repo and where each value came from. A commit can still take its identity from environment variables like `GIT_AUTHOR_EMAIL`, which are outside this view. The sidebar also shows how the system, global, local, and worktree files fit together, including which `include` and `includeIf` files apply.

![The Git Configuration view showing the configured user name and email, their source files, and an applied conditional include](images/sidebar-git-configuration.png)

For the whole picture, **Show Effective Git Configuration** opens a read-only view of the values Git sees. You can open any of the source files in the editor when you want to make a change yourself. Saving and applying named Git identities is on the [Personas roadmap](https://github.com/SamErde/Personas/blob/main/docs/roadmap.md).

## Give it a try

Open Personas from the Activity Bar after you install it. By default, the sidebar and the Extension Matrix open together. Compare two of your profiles, then check a cell to add an extension or clear one to remove it. If you've only ever used one VS Code profile, try making a Writing profile and see what you'd keep in it!

Personas runs in local desktop VS Code Stable or Insiders 1.101 or newer on Windows, macOS, and Linux. It manages the local desktop install and needs a local window, so SSH, WSL, dev containers, and VS Code for the Web are outside its current scope. The Git view needs a local Git installation. See the [user guide](https://github.com/SamErde/Personas/blob/v1.6.0/docs/user-guide.md) for more details.

Thanks for trying it out! What profiles do you keep around, and what would make them easier to manage? I'd love to hear what you think in the [GitHub issues](https://github.com/SamErde/Personas/issues).

Sam
