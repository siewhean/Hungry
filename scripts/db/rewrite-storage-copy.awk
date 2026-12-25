/^COPY .* FROM stdin;$/ && !inside {
  inside = 1
  print
  next
}
$0 == "\\." && inside {
  inside = 0
  print
  next
}
inside {
  remaining = $0
  while ((offset = index(remaining, old)) > 0) {
    printf "%s%s", substr(remaining, 1, offset - 1), new
    remaining = substr(remaining, offset + length(old))
  }
  print remaining
  next
}
{ print }
