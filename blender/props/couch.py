'''Two-seat lounge couch with plump cushions, a pillow, a folded throw and wooden legs.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.couch('c_'), 'couch')
export()
