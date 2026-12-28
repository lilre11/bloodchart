-- Never returns. Blood Charts stops it and shows "Lua: too slow: ..." instead of a line.

name = "Forever"

function bar(o, h, l, c, v, t)
  while true do end
end
