'''Rolling whiteboard in a wooden frame, with a drawn plan, sticky notes and a marker tray.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.rolling_board('w_'), 'whiteboard')
export()
