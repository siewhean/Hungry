set -e
"$B" -b --factory-startup --python-exit-code 1 -P master.py -- "$1.blend" > /tmp/bao-master.log
shiftname=$1
shift
"$B" -b --factory-startup "$shiftname.blend" --python-exit-code 1 -P portrait.py -- "$@" >/tmp/bao-portrait.log
