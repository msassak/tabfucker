Let's fuck some tabs

```
git checkout https://github.com/msassak/tabfucker.git
cd tabfucker
cp config.json.tmpl config.json
```

Now open chrome go to chrome://extensions -> Load unpacked -> select tabfucker directory, enjoy.

When you open a page that's already open in another tab, the new tab gets a full-page
flashing THIS IS A DUPE warning (click it to dismiss), and the original tab is marked
in the tab bar: its title starts with `ORIGINAL · ` and its icon turns into a yellow
check badge until the dupe is closed. Drawing on pages needs access to http/https
sites, so Chrome asks for "read and change your data on all websites" when you load
or reload it.
