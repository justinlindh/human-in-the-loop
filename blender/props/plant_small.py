'''Small plant: broad leaves in a cream pot dipped in terracotta.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.bush('p_'), 'plant_small')
export()
