'''Open bookshelf on short legs: books in runs of colour, with keepsakes and a plant between them.'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.bookshelf('b_'), 'bookshelf')
export()
