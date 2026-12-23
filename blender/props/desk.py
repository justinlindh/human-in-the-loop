'''Work desk. The game squeezes it to 0.74 of its width, so its round legs are drawn wide.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.desk('d_', wide=1.35), 'desk')
export()
