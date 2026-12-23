'''Award trophy: a stepped wooden plinth with a two-handled gold cup.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.trophy('t_', 0, 0, 0, s=1.1, fine=True), 'trophy')
scale_all(1.25)
export()
